import { useId } from 'react';

/**
 * iOS's SEGMENTED CONTROL: a capsule, and a thumb that slides to the choice.
 * Real radio buttons under it, so the arrow keys and a screen reader work as
 * they do on any other radio group. The tab stop is spelled out because Safari
 * passes over a plain control unless a Mac setting says otherwise.
 */
export function Segmented<T extends string>({
  className,
  label,
  labelOf,
  onChange,
  options,
  value,
}: {
  className?: string;
  /** Spoken: what is being chosen. */
  label: string;
  labelOf: (option: T) => string;
  onChange: (option: T) => void;
  options: readonly T[];
  value: T;
}) {
  const name = useId();
  return (
    <div
      className={className ? `segments ${className}` : 'segments'}
      role="radiogroup"
      aria-label={label}
      style={
        {
          '--of': options.length,
          '--at': options.indexOf(value),
        } as React.CSSProperties
      }
    >
      <span className="segments-thumb" aria-hidden="true" />
      {options.map(option => (
        <label key={option}>
          <input
            type="radio"
            className="sr"
            tabIndex={0}
            name={name}
            checked={option === value}
            onChange={() => onChange(option)}
          />
          <span>{labelOf(option)}</span>
        </label>
      ))}
    </div>
  );
}
