#include <audioapi/core/BaseAudioContext.h>
#include <audioapi/core/effects/ConvolverNode.h>
#include <audioapi/core/utils/AudioGraphManager.h>
#include <audioapi/core/utils/Constants.h>
#include <audioapi/types/NodeOptions.h>
#include <audioapi/utils/AudioArray.hpp>

#include <algorithm>
#include <memory>
#include <utility>
#include <vector>

namespace audioapi {
ConvolverNode::ConvolverNode(
    const std::shared_ptr<BaseAudioContext> &context,
    const ConvolverOptions &options)
    : AudioNode(context, options),
      gainCalibrationSampleRate_(context->getSampleRate()),
      remainingSegments_(0),
      internalBufferIndex_(0),
      signalledToStop_(false),
      scaleFactor_(1.0f),
      intermediateBuffer_(nullptr),
      buffer_(nullptr),
      internalBuffer_(nullptr) {
  isInitialized_.store(true, std::memory_order_release);
}

void ConvolverNode::setBuffer(
    const std::shared_ptr<AudioBuffer> &buffer,
    std::vector<std::unique_ptr<Convolver>> convolvers,
    const std::shared_ptr<ThreadPool> &threadPool,
    const std::shared_ptr<DSPAudioBuffer> &internalBuffer,
    const std::shared_ptr<DSPAudioBuffer> &intermediateBuffer,
    float scaleFactor) {
  std::shared_ptr<BaseAudioContext> context = context_.lock();
  if (context == nullptr) {
    return;
  }

  auto graphManager = context->getGraphManager();

  if (buffer_) {
    graphManager->addAudioBufferForDestruction(std::move(buffer_));
  }

  // TODO move convolvers, thread pool and DSPAudioBuffers destruction to graph manager as well

  buffer_ = buffer;
  convolvers_ = std::move(convolvers);
  threadPool_ = threadPool;
  internalBuffer_ = internalBuffer;
  intermediateBuffer_ = intermediateBuffer;
  scaleFactor_ = scaleFactor;
  internalBufferIndex_ = 0;
}

float ConvolverNode::calculateNormalizationScale(const std::shared_ptr<AudioBuffer> &buffer) const {
  auto numberOfChannels = buffer->getNumberOfChannels();
  auto length = buffer->getSize();

  float power = 0;

  for (size_t channel = 0; channel < numberOfChannels; ++channel) {
    float channelPower = 0;
    auto channelData = buffer->getChannel(channel)->span();
    for (size_t i = 0; i < length; ++i) {
      float sample = channelData[i];
      channelPower += sample * sample;
    }
    power += channelPower;
  }

  power = std::sqrt(power / (numberOfChannels * length));
  power = std::max(power, MIN_IR_POWER);
  power = 1 / power;
  power *= std::pow(10, GAIN_CALIBRATION * 0.05f);
  power *= gainCalibrationSampleRate_ / buffer->getSampleRate();

  return power;
}

void ConvolverNode::onInputDisabled() {
  numberOfEnabledInputNodes_ -= 1;
  if (isEnabled() && numberOfEnabledInputNodes_ == 0) {
    signalledToStop_ = true;
    remainingSegments_ = convolvers_.at(0)->getSegCount();
  }
}

// processing pipeline: processingBuffer -> intermediateBuffer_ -> audioBuffer_ (mixing
// with intermediateBuffer_)
std::shared_ptr<DSPAudioBuffer> ConvolverNode::processNode(
    const std::shared_ptr<DSPAudioBuffer> &processingBuffer,
    int framesToProcess) {
  if (processingBuffer->getSize() != RENDER_QUANTUM_SIZE) {
    printf(
        "[AUDIOAPI WARN] convolver requires 128 buffer size for each render quantum, otherwise quality of convolution is very poor\n");
  }
  // PATCH: an input that came back cancels the ring-out. `onInputDisabled`
  // sets `signalledToStop_` when the last input goes quiet, and upstream only
  // clears it once the tail has run out and the node has disabled itself — so
  // an upstream rewire (a node unplugged and replugged a few quanta later)
  // still disabled this convolver mid-playback, and with it every node after
  // it: the destination stopped pulling the source, and playback froze with
  // the transport still "playing" (Sound Shaper, 2026-12-15).
  if (signalledToStop_ && numberOfEnabledInputNodes_ > 0) {
    signalledToStop_ = false;
  }
  if (signalledToStop_) {
    if (remainingSegments_ > 0) {
      remainingSegments_--;
    } else {
      disable();
      signalledToStop_ = false;
      internalBufferIndex_ = 0;
      return processingBuffer;
    }
  }
  if (internalBufferIndex_ < framesToProcess) {
    performConvolution(processingBuffer); // result returned to intermediateBuffer_
    audioBuffer_->sum(*intermediateBuffer_);

    internalBuffer_->copy(*audioBuffer_, 0, internalBufferIndex_, RENDER_QUANTUM_SIZE);
    internalBufferIndex_ += RENDER_QUANTUM_SIZE;
  }
  audioBuffer_->zero();
  audioBuffer_->copy(*internalBuffer_, 0, 0, framesToProcess);
  auto remainingFrames = static_cast<int>(internalBufferIndex_ - framesToProcess);
  if (remainingFrames > 0) {
    for (size_t ch = 0; ch < internalBuffer_->getNumberOfChannels(); ++ch) {
      internalBuffer_->getChannel(ch)->copyWithin(framesToProcess, 0, remainingFrames);
    }
  }

  internalBufferIndex_ -= framesToProcess;

  for (int i = 0; i < audioBuffer_->getNumberOfChannels(); ++i) {
    audioBuffer_->getChannel(i)->scale(scaleFactor_);
  }

  return audioBuffer_;
}

// SOUND SHAPER PATCH: the convolution runs ON the render thread.
//
// Upstream schedules one task per channel onto a ThreadPool and then calls
// `threadPool_->wait()` — every 128-frame quantum (2.67 ms), 375 times a
// second, the real-time audio thread hands its work through a normal-priority
// load-balancer thread to normal-priority workers and blocks until they
// finish. Any moment the scheduler prefers something else (UI animation, the
// Shape sheet's live scopes, the system starting its own audio) the callback
// misses its deadline: a priority inversion with a crackle at the end of it.
//
// The work itself is small. Uniform-partitioned FFT convolution at Sound
// Shaper's longest response (High reverb plus echo taps, ~2.6 s, 960
// segments) measured 37 us per channel per quantum on an M-class core, 1.4 %
// of the quantum — so doing both channels inline costs a few percent of one
// core and removes the cross-thread wait entirely. The pool is still built by
// `setBuffer`; it simply never receives work.
void ConvolverNode::performConvolution(const std::shared_ptr<DSPAudioBuffer> &processingBuffer) {
  if (processingBuffer->getNumberOfChannels() == 1) {
    for (size_t i = 0; i < convolvers_.size(); ++i) {
      convolvers_[i]->process(
          *processingBuffer->getChannel(0), *intermediateBuffer_->getChannel(i));
    }
  } else if (processingBuffer->getNumberOfChannels() == 2) {
    // 2-channel response: L→L, R→R. 4-channel ("true stereo") response:
    // inputs {0, 0, 1, 1} into outputs {0, 3, 2, 1}, as upstream maps them.
    static constexpr int kStereoIn[] = {0, 1};
    static constexpr int kStereoOut[] = {0, 1};
    static constexpr int kTrueStereoIn[] = {0, 0, 1, 1};
    static constexpr int kTrueStereoOut[] = {0, 3, 2, 1};
    const bool trueStereo = convolvers_.size() == 4;
    const int *inputMap = trueStereo ? kTrueStereoIn : kStereoIn;
    const int *outputMap = trueStereo ? kTrueStereoOut : kStereoOut;
    const size_t count = std::min(convolvers_.size(), trueStereo ? size_t{4} : size_t{2});
    for (size_t i = 0; i < count; ++i) {
      convolvers_[i]->process(
          *processingBuffer->getChannel(inputMap[i]),
          *intermediateBuffer_->getChannel(outputMap[i]));
    }
  }
}
} // namespace audioapi
