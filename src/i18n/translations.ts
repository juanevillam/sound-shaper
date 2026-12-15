export const translations = {
  en: {
    errors: {
      title: 'An Error Occurred',
      message: 'An unexpected error occurred.',
      retry: 'Try Again',
    },
    app: {
      title: 'Sound Shaper',
      settings: 'Settings',
      soundEdit: 'New Sound',
      soundEditExisting: 'Edit Sound',
    },
    common: {
      back: 'Back',
      cancel: 'Cancel',
      close: 'Close',
      retry: 'Try Again',
      // ARTWORK, the voice table's word for a picture that stands for a
      // recording — and the same word this app's editor already uses. It read
      // "Choose an Emoji", carried over from Topper's item editor before that
      // app had a real picker, in an app that has never had an emoji feature.
      pickMedia: 'Choose Artwork',
    },
    welcome: {
      features: {
        library: {
          title: 'Your Sounds, Your Way',
          subtitle:
            'Upload the sounds you already have and play them your way.',
        },
        shape: {
          title: 'Shape the Sound',
          subtitle: 'Slow it down, speed it up, bend the pitch.',
        },
        clip: {
          title: 'Clip the Best Parts',
          subtitle: "Mark a sound's best seconds and jump right back to them.",
        },
      },
      button: {
        google: {
          label: 'Continue with Google',
          loadingLabel: 'Signing in…',
        },
        apple: {
          label: 'Continue with Apple',
          loadingLabel: 'Signing in…',
        },
      },
      legal: {
        text: "By continuing, you agree to Sound Shaper's {privacy} and {terms}.",
        privacy: 'Privacy Policy',
        terms: 'Terms and Conditions',
      },
    },
    home: {
      addSound: 'Add Sound',
      addSoundFormat: 'MP3 files only',
      error: {
        title: "Couldn't Load Your Sounds",
        subtitle: 'Check your connection and try again.',
      },
    },
    player: {
      title: 'Now Playing',
      // The scrubber's VoiceOver label; its value is the elapsed time.
      position: 'Playback Position',
      positionValue: '{elapsed} of {total}',
      empty: 'No Sounds Yet',
      emptyHint: 'Add a sound to start listening.',
      play: 'Play',
      pause: 'Pause',
      next: 'Next Sound',
      previous: 'Previous Sound',
      speed: 'Playback Speed',
      keepPitch: 'Preserve Pitch',
      keepPitchDescription: 'Keeps the original pitch at any speed.',
      nextRoom: 'Next Room',
      nextRoomDescription:
        'Plays the sound as if it were coming from another room, muffled through a wall.',
      echo: 'Echo',
      echoDescription: 'Adds a short repeat, so the sound arrives twice.',
      reverb: 'Reverb',
      reverbDescription:
        'Places the sound in a large, soft room that rings on after it.',
      bassBoost: 'Bass Boost',
      bassBoostDescription:
        'Raises the low end and makes the sound heavier and louder.',
      // 8D AUDIO (2026-12-14): the edit's own name, which is why it is not
      // reworded — like the Styles, people search for it by this name.
      eightD: '8D Audio',
      eightDDescription:
        'Moves the sound slowly around your head. Best with headphones.',
      // A lap's length, for the inspector's header — "8 s per lap".
      eightDLap: '{seconds} s per lap',
      // STYLES (2026-12-14): the edits people know by name, one pick each.
      // The names are the edits' own, which is why they are not reworded.
      style: {
        title: 'Style',
        intensity: 'Intensity',
        description:
          "Applies a familiar edit in one step. Its speed follows each sound's tempo.",
        original: 'Original',
        slowed: 'Slowed',
        ultraSlowed: 'Ultra Slowed',
        spedUp: 'Sped Up',
      },
      // DJ JUAN (2026-11-04, renamed 2026-11-08).
      autoDj: 'DJ Juan',
      autoDjDescription:
        'Plays this sound, or your whole library, through one of 70 sets of effects that follow the beat.',
      // DJ JUAN'S SCREEN. The sets' own names (`lib/autoDj/setLibrary.ts`)
      // are proper names, the same in every language.
      dj: {
        mode: { sound: 'This Sound', all: 'All Sounds' },
        choose: 'Choose a Set',
        idle: 'Tap or slide over the pads to choose.',
        readingSound: 'Reading the sound…',
        readingLibrary: 'Reading library: {ready} of {total}',
        shuffle: 'Shuffle',
        stop: 'Stop',
        pad: 'Set {n}, {name}, {family}',
        inBars: 'Next: {what} in {n} bars',
        inOneBar: 'Next: {what} in 1 bar',
        inSeconds: 'Next: {what} in {n} s',
        cue: {
          intro: 'Intro',
          verse: 'Verse',
          build: 'Build',
          peak: 'Drop',
          break: 'Break',
          outro: 'Outro',
          restart: 'Restart',
          cut: 'New Sound',
        },
        family: {
          slowed: 'Slowed',
          ultra: 'Ultra',
          spedUp: 'Sped Up',
          bass: 'Bass',
          space: 'Space',
          orbit: '8D',
          echo: 'Echo',
        },
      },
      shape: {
        title: 'Shape',
        custom: 'Custom',
        none: 'None',
        pitchOff: 'Pitch Off',
        presets: 'Presets',
        // Under the inspector: what is on besides the tab being looked at.
        alsoOn: 'Also on: {items}.',
        alsoOnItem: '{name} {value}',
        alsoOnSeparator: ', ',
        // THE INSPECTOR'S TILES — one word each, five across a card.
        tiles: {
          eq: 'EQ',
          echo: 'Echo',
          reverb: 'Reverb',
          bassBoost: 'Bass',
          eightD: '8D',
          nextRoom: 'Room',
        },
        // ONE level vocabulary for both graded effects (Echo, Next Room) — a
        // second copy per effect would be the same word with two homes.
        levels: {
          off: 'Off',
          low: 'Low',
          medium: 'Medium',
          high: 'High',
        },
      },
      menu: {
        edit: 'Edit Sound',
        // THE BAR'S LABEL, one word. `edit` above is the full phrase and stays
        // the compartment's accessibility label, where the extra word is worth
        // having; on the bar it is a card title beside "Shape" and "Clips" and
        // has to read as one of them.
        editShort: 'Edit',
      },
      eq: {
        title: 'Equalizer',
        hint: 'Bass on the left, treble on the right.',
        // The Shape inspector's Equalizer: the curve itself is the control.
        description:
          'Each slider sets one band, from bass at the top to treble at the bottom. A preset is a starting point.',
        presets: {
          flat: 'Flat',
          bass: 'Bass',
          vocal: 'Vocal',
          treble: 'Treble',
          warm: 'Warm',
          bright: 'Bright',
        },
      },
      clips: {
        title: 'Clips',
        new: 'New Clip',
        edit: 'Edit Clip',
        editAction: 'Edit',
        preview: 'Preview',
        saveClip: 'Save',
        // The editor's door is the + above — the old copy described the
        // retired on-scrubber framing.
        empty: 'Tap + to save your favorite part.',
        none: 'No Clips Yet',
        loadError: "Couldn't Load Clips",
        loadErrorHint: 'Check your connection and try again.',
        // THE BAR'S SUMMARY, not the sheet's empty title. `none` above is an
        // empty-STATE title and was being used as a VALUE under the label
        // "Clips", where Apple writes one word — Settings says "Ringtone:
        // None". It also did not fit: 79.4pt of ink in an 86pt box, which
        // crowded the bar's trailing glyph.
        noneSummary: 'None',
        count: '{n} saved',
        // Names the glyph that marks the sounding row. COLOUR ALONE IS NOT AN
        // INDICATOR, so the accent is paired with a mark — and a mark needs a
        // name for anyone who cannot see it. Music does the same.
        playing: 'Now Playing',
        // THE CLIPS SHEET'S REPEAT ROW — Music's word for the control, and
        // each option names WHAT repeats rather than how ("This Clip", not
        // "One"), because a clip run can cross sounds and "All" alone would
        // not say all of what.
        repeat: {
          label: 'Repeat',
          off: 'Off',
          clip: 'This Clip',
          sound: "This Sound's Clips",
          all: 'All Clips',
        },
        delete: 'Delete Clip',
        // A DIALOG, not an undo toast, and the reason is the container. A
        // snackbar fired from inside an open Compose `ModalBottomSheet` draws
        // BEHIND it — that sheet is its own window above the RN root, which is
        // what `SnackbarOutlet` exists to solve on iOS and what Android has no
        // outlet for. So the confirmation has to live in a window of its own,
        // which is exactly what the sound editor's delete already does one
        // sheet over.
        deleteConfirm: {
          title: 'Delete This Clip?',
          message: "The clip will be deleted. This can't be undone.",
          confirm: 'Delete',
          cancel: 'Cancel',
        },
        // VoiceOver only — the trim frame's three adjustable elements.
        selection: 'Clip',
        startHandle: 'Clip Start',
        endHandle: 'Clip End',
        skipBack: 'Skip back {s} seconds',
        skipForward: 'Skip forward {s} seconds',
        // THE BAND WITH NO WAVE IN IT — shown only when the decode failed,
        // never while it runs (that is the bone's job). A status line, so
        // sentence case; it names the failure and stops there, because there
        // is nothing for anyone to do: the ruler, the handles and the
        // transport are all duration-derived, so the clip can still be
        // trimmed and saved, and reopening the editor retries the decode.
        waveformUnavailable: "Couldn't load the waveform.",
      },
    },
    soundEdit: {
      name: {
        label: 'Title',
      },
      subtitle: {
        label: 'Subtitle (Optional)',
      },
      art: {
        add: 'Add Artwork',
        change: 'Change Artwork',
        // Artwork is optional — a ringtone or a voice memo has none, and the
        // picture a file was shipped with is not one the person has to keep.
        remove: 'Remove Artwork',
      },
      save: 'Add',
      saveExisting: 'Save',
      delete: 'Delete Sound',
      deleteConfirm: {
        title: 'Delete This Sound?',
        message:
          "The sound and its file will be deleted. This can't be undone.",
        confirm: 'Delete',
        cancel: 'Cancel',
      },
    },
    trophies: {
      title: 'Trophies',
      locked: 'Locked',
      earned: 'Earned',
      available: 'Available',
      unlocked: 'Trophy Unlocked',
      tier: {
        bronze: 'Bronze',
        silver: 'Silver',
        gold: 'Gold',
        platinum: 'Platinum',
      },
      items: {
        'first-sound': {
          description: 'Add your first sound.',
        },
        'first-shape': {
          description: 'Shape a sound — bend a band or change the speed.',
        },
        'first-clip': {
          description: 'Save your first clip.',
        },
        library: {
          description: 'Keep {count} sounds in your library.',
        },
        listening: {
          description: 'Listen for {count} minutes in total.',
        },
        'saved-clips': {
          description: 'Save {count} clips of your own.',
        },
        platinum: {
          description: 'Earn every other trophy.',
        },
      },
    },
    settings: {
      account: {
        sheetTitle: 'Account',
        noName: 'Your Account',
        // The legend under the name on Settings' account banner — what is
        // behind the row, in Apple's construction (App Store: "Account info,
        // payments and settings"). Sentence case, no period: it is a
        // description, not a label.
        summary: 'Account info and trophies',
      },
      manageAccount: {
        infoTitle: 'Account Information',
        name: 'Name',
        // The Name row's value when there is none — Sign in with Apple
        // shares a name only if the person chooses to. A label for the
        // action the row now offers, not a placeholder identity.
        addName: 'Add Name',
        nameDialog: {
          title: 'Name',
          fieldLabel: 'Name',
          confirm: 'Save',
          cancel: 'Cancel',
        },
        // Contacts' own words for a person's photo, as Topper's editors use.
        photo: {
          add: 'Add Photo',
          change: 'Change Photo',
          remove: 'Remove Photo',
          cancel: 'Cancel',
        },
        email: 'Email',
        memberSince: 'Member Since',
        deleteAccount: 'Delete Account',
        deleteAccountHint: 'Your sounds and clips are deleted permanently.',
        deleteDialog: {
          title: 'Delete This Account?',
          message:
            "All of your sounds and clips will be deleted permanently. This can't be undone.",
          confirm: 'Delete',
          cancel: 'Cancel',
          confirmTitle: 'Delete Account Permanently?',
          confirmMessage:
            'Your account and all of its data will be deleted permanently.',
          confirmCta: 'Delete Account',
        },
      },
      general: {
        title: 'General',
      },
      legal: {
        title: 'Legal',
      },
      language: {
        label: 'Language',
        en: 'English',
        es: 'Español',
        zh: '中文',
      },
      theme: {
        label: 'Appearance',
        light: 'Light',
        dark: 'Dark',
        system: 'Automatic',
      },
      install: {
        label: 'Install App',
        title: 'Install Sound Shaper',
        ios: 'Tap Share in Safari, then choose "Add to Home Screen".',
        mac: 'In Safari, open File in the menu bar and choose "Add to Dock…", or open in Chrome to install.',
        done: 'OK',
      },
      signOut: 'Sign Out',
      signOutDialog: {
        title: 'Sign Out?',
        message: "You'll need to sign in again to see your library.",
        cancel: 'Cancel',
        confirm: 'Sign Out',
      },
      about: {
        title: 'About',
        appVersion: 'Sound Shaper Version',
      },
    },
    widget: {
      // THE HOME SCREEN WIDGET DRAWS NO COPY OF ITS OWN. It is a separate
      // process and cannot reach this file, so the app resolves these in the
      // person's language and writes them into the shared snapshot the widget
      // reads (`useWidgetSync`). The widget's own English constants are a
      // fallback for the gallery before the app has ever run, nothing more.
      library: {
        name: 'Library',
        description: 'Your sounds, a tap away.',
        empty: 'No Sounds Yet',
      },
    },
    snackbar: {
      'google-sign-in-failed': "Couldn't sign in with Google. Try again.",
      'apple-sign-in-failed': "Couldn't sign in with Apple. Try again.",
      'sign-out-failed': "Couldn't sign out. Try again.",
      'session-expired': 'Your session expired. Sign in again.',
      'sound-created': 'Sound added',
      'sound-updated': 'Sound updated',
      'sound-save-failed': "Couldn't save the sound. Try again.",
      'sound-deleted': 'Sound deleted',
      'reorder-failed': "Couldn't reorder your sounds. Try again.",
      'sound-delete-failed': "Couldn't delete the sound. Try again.",
      'clip-created': 'Clip saved',
      'clip-updated': 'Clip updated',
      'clip-save-failed': "Couldn't save the clip. Try again.",
      'clip-deleted': 'Clip deleted',
      'clip-delete-failed': "Couldn't delete the clip. Try again.",
      'delete-account-failed': "Couldn't delete the account. Try again.",
      'profile-name-failed': "Couldn't save your name. Try again.",
      'profile-photo-failed': "Couldn't change your photo. Try again.",
      'sound-too-large': 'This file is too large. Choose one under 20 MB.',
      'picture-too-large': 'This picture is too large. Choose one under 5 MB.',
      'library-full': 'Your library is full. Delete a sound to add another.',
      'daily-limit':
        "You've added as many sounds as you can today. Try again tomorrow.",
      'delete-account-reauth':
        'Sign out, sign in again, and then try deleting.',
    },
  },
  es: {
    errors: {
      title: 'Se produjo un error',
      message: 'Se produjo un error inesperado.',
      retry: 'Reintentar',
    },
    app: {
      title: 'Sound Shaper',
      settings: 'Ajustes',
      soundEdit: 'Nuevo sonido',
      soundEditExisting: 'Editar sonido',
    },
    common: {
      back: 'Atrás',
      cancel: 'Cancelar',
      close: 'Cerrar',
      retry: 'Reintentar',
      pickMedia: 'Elegir ilustración',
    },
    welcome: {
      features: {
        library: {
          title: 'Tus sonidos, a tu manera',
          subtitle:
            'Sube los sonidos que ya tienes y reprodúcelos a tu manera.',
        },
        shape: {
          title: 'Moldea el sonido',
          subtitle: 'Ralentízalo, aceléralo, ajusta el tono.',
        },
        clip: {
          title: 'Recorta las mejores partes',
          subtitle:
            'Marca los mejores segundos de un sonido y vuelve a ellos al instante.',
        },
      },
      button: {
        google: {
          label: 'Continuar con Google',
          loadingLabel: 'Iniciando sesión…',
        },
        apple: {
          label: 'Continuar con Apple',
          loadingLabel: 'Iniciando sesión…',
        },
      },
      legal: {
        text: 'Al continuar, aceptas la {privacy} y los {terms} de Sound Shaper.',
        privacy: 'Política de privacidad',
        terms: 'Términos y condiciones',
      },
    },
    home: {
      addSound: 'Añadir sonido',
      addSoundFormat: 'Solo archivos MP3',
      error: {
        title: 'No se pudieron cargar tus sonidos',
        subtitle: 'Comprueba tu conexión y vuelve a intentarlo.',
      },
    },
    player: {
      title: 'Reproduciendo',
      position: 'Posición de reproducción',
      positionValue: '{elapsed} de {total}',
      empty: 'Aún no hay sonidos',
      emptyHint: 'Añade un sonido para empezar a escuchar.',
      play: 'Reproducir',
      pause: 'Pausa',
      next: 'Siguiente sonido',
      previous: 'Sonido anterior',
      speed: 'Velocidad de reproducción',
      keepPitch: 'Conservar el tono',
      keepPitchDescription: 'Conserva el tono original a cualquier velocidad.',
      nextRoom: 'Habitación contigua',
      nextRoomDescription:
        'Reproduce el sonido como si viniera de otra habitación, amortiguado por una pared.',
      echo: 'Eco',
      echoDescription:
        'Añade una repetición corta, para que el sonido llegue dos veces.',
      reverb: 'Reverberación',
      reverbDescription:
        'Coloca el sonido en una sala grande y suave que sigue sonando después.',
      bassBoost: 'Refuerzo de graves',
      bassBoostDescription:
        'Sube los graves y hace que el sonido sea más pesado y más fuerte.',
      eightD: 'Audio 8D',
      eightDDescription:
        'Mueve el sonido lentamente alrededor de tu cabeza. Mejor con auriculares.',
      eightDLap: '{seconds} s por vuelta',
      style: {
        title: 'Estilo',
        intensity: 'Intensidad',
        description:
          'Aplica una edición conocida en un solo paso. Su velocidad sigue el tempo de cada sonido.',
        original: 'Original',
        slowed: 'Ralentizado',
        ultraSlowed: 'Ultra ralentizado',
        spedUp: 'Acelerado',
      },
      autoDj: 'DJ Juan',
      autoDjDescription:
        'Reproduce este sonido, o toda tu biblioteca, con uno de sus 70 sets de efectos que siguen el ritmo.',
      // DJ JUAN'S SCREEN. The sets' own names (`lib/autoDj/setLibrary.ts`)
      // are proper names, the same in every language.
      dj: {
        mode: { sound: 'Este sonido', all: 'Todos' },
        choose: 'Elige un set',
        idle: 'Toca o desliza sobre los pads para elegir.',
        readingSound: 'Leyendo el sonido…',
        readingLibrary: 'Leyendo biblioteca: {ready} de {total}',
        shuffle: 'Aleatorio',
        stop: 'Detener',
        pad: 'Set {n}, {name}, {family}',
        inBars: 'Siguiente: {what} en {n} compases',
        inOneBar: 'Siguiente: {what} en 1 compás',
        inSeconds: 'Siguiente: {what} en {n} s',
        cue: {
          intro: 'Intro',
          verse: 'Verso',
          build: 'Subida',
          peak: 'Drop',
          break: 'Pausa',
          outro: 'Final',
          restart: 'Reinicio',
          cut: 'Nuevo sonido',
        },
        family: {
          slowed: 'Lento',
          ultra: 'Ultra',
          spedUp: 'Rápido',
          bass: 'Graves',
          space: 'Espacio',
          orbit: '8D',
          echo: 'Eco',
        },
      },
      shape: {
        title: 'Moldear',
        custom: 'Personalizado',
        none: 'Ninguno',
        pitchOff: 'Tono libre',
        presets: 'Ajustes preestablecidos',
        alsoOn: 'También con: {items}.',
        alsoOnItem: '{name} ({value})',
        alsoOnSeparator: ', ',
        tiles: {
          eq: 'EQ',
          echo: 'Eco',
          reverb: 'Reverb',
          bassBoost: 'Graves',
          eightD: '8D',
          nextRoom: 'Contigua',
        },
        levels: {
          off: 'No',
          low: 'Bajo',
          medium: 'Medio',
          high: 'Alto',
        },
      },
      menu: {
        edit: 'Editar sonido',
        editShort: 'Editar',
      },
      eq: {
        title: 'Ecualizador',
        hint: 'Graves a la izquierda, agudos a la derecha.',
        description:
          'Cada control ajusta una banda, de los graves arriba a los agudos abajo. Un ajuste preestablecido es un punto de partida.',
        presets: {
          flat: 'Plano',
          bass: 'Graves',
          vocal: 'Voz',
          treble: 'Agudos',
          warm: 'Cálido',
          bright: 'Brillante',
        },
      },
      clips: {
        title: 'Clips',
        new: 'Nuevo clip',
        edit: 'Editar clip',
        editAction: 'Editar',
        preview: 'Previsualizar',
        saveClip: 'Guardar',
        empty: 'Toca + para guardar tu parte favorita.',
        none: 'Aún no hay clips',
        loadError: 'No se pudieron cargar los clips',
        loadErrorHint: 'Comprueba tu conexión y vuelve a intentarlo.',
        noneSummary: 'Ninguno',
        count: '{n} guardados',
        playing: 'Reproduciendo',
        repeat: {
          label: 'Repetir',
          off: 'Desactivado',
          clip: 'Este clip',
          sound: 'Clips de este sonido',
          all: 'Todos los clips',
        },
        delete: 'Eliminar clip',
        deleteConfirm: {
          title: '¿Eliminar este clip?',
          message: 'El clip se eliminará. Esta acción no se puede deshacer.',
          confirm: 'Eliminar',
          cancel: 'Cancelar',
        },
        selection: 'Clip',
        startHandle: 'Inicio del clip',
        endHandle: 'Fin del clip',
        skipBack: 'Retroceder {s} segundos',
        skipForward: 'Avanzar {s} segundos',
        waveformUnavailable: 'No se pudo cargar la forma de onda.',
      },
    },
    soundEdit: {
      name: {
        label: 'Título',
      },
      subtitle: {
        label: 'Subtítulo (opcional)',
      },
      art: {
        add: 'Añadir ilustración',
        change: 'Cambiar ilustración',
        remove: 'Quitar ilustración',
      },
      save: 'Añadir',
      saveExisting: 'Guardar',
      delete: 'Eliminar sonido',
      deleteConfirm: {
        title: '¿Eliminar este sonido?',
        message:
          'El sonido y su archivo se eliminarán. Esta acción no se puede deshacer.',
        confirm: 'Eliminar',
        cancel: 'Cancelar',
      },
    },
    trophies: {
      title: 'Trofeos',
      locked: 'Bloqueado',
      earned: 'Conseguido',
      available: 'Disponibles',
      unlocked: 'Trofeo desbloqueado',
      tier: {
        bronze: 'Bronce',
        silver: 'Plata',
        gold: 'Oro',
        platinum: 'Platino',
      },
      items: {
        'first-sound': {
          description: 'Añade tu primer sonido.',
        },
        'first-shape': {
          description:
            'Moldea un sonido: ajusta una banda o cambia la velocidad.',
        },
        'first-clip': {
          description: 'Guarda tu primer clip.',
        },
        library: {
          description: 'Ten {count} sonidos en tu biblioteca.',
        },
        listening: {
          description: 'Escucha {count} minutos en total.',
        },
        'saved-clips': {
          description: 'Guarda {count} clips propios.',
        },
        platinum: {
          description: 'Consigue todos los demás trofeos.',
        },
      },
    },
    settings: {
      account: {
        sheetTitle: 'Cuenta',
        noName: 'Tu cuenta',
        summary: 'Información de la cuenta y trofeos',
      },
      manageAccount: {
        infoTitle: 'Información de la cuenta',
        name: 'Nombre',
        addName: 'Añadir nombre',
        nameDialog: {
          title: 'Nombre',
          fieldLabel: 'Nombre',
          confirm: 'Guardar',
          cancel: 'Cancelar',
        },
        photo: {
          add: 'Añadir foto',
          change: 'Cambiar foto',
          remove: 'Quitar foto',
          cancel: 'Cancelar',
        },
        email: 'Correo electrónico',
        memberSince: 'Miembro desde',
        deleteAccount: 'Eliminar cuenta',
        deleteAccountHint: 'Tus sonidos y clips se eliminan permanentemente.',
        deleteDialog: {
          title: '¿Eliminar esta cuenta?',
          message:
            'Todos tus sonidos y clips se eliminarán permanentemente. Esta acción no se puede deshacer.',
          confirm: 'Eliminar',
          cancel: 'Cancelar',
          confirmTitle: '¿Eliminar la cuenta permanentemente?',
          confirmMessage:
            'Tu cuenta y todos sus datos se eliminarán permanentemente.',
          confirmCta: 'Eliminar cuenta',
        },
      },
      general: {
        title: 'General',
      },
      legal: {
        title: 'Legal',
      },
      language: {
        label: 'Idioma',
        en: 'English',
        es: 'Español',
        zh: '中文',
      },
      theme: {
        label: 'Apariencia',
        light: 'Claro',
        dark: 'Oscuro',
        system: 'Automático',
      },
      install: {
        label: 'Instalar aplicación',
        title: 'Instalar Sound Shaper',
        ios: 'Toca Compartir en Safari y elige «Agregar a pantalla de inicio».',
        mac: 'En Safari, abre Archivo en la barra de menú y elige «Agregar al Dock…», o ábrela en Chrome para instalarla.',
        done: 'OK',
      },
      signOut: 'Cerrar sesión',
      signOutDialog: {
        title: '¿Cerrar sesión?',
        message: 'Tendrás que iniciar sesión de nuevo para ver tu biblioteca.',
        cancel: 'Cancelar',
        confirm: 'Cerrar sesión',
      },
      about: {
        title: 'Acerca de',
        appVersion: 'Versión de Sound Shaper',
      },
    },
    widget: {
      library: {
        name: 'Biblioteca',
        description: 'Tus sonidos, a un toque.',
        empty: 'Aún no hay sonidos',
      },
    },
    snackbar: {
      'google-sign-in-failed':
        'No se pudo iniciar sesión con Google. Vuelve a intentarlo.',
      'apple-sign-in-failed':
        'No se pudo iniciar sesión con Apple. Vuelve a intentarlo.',
      'sign-out-failed': 'No se pudo cerrar sesión. Vuelve a intentarlo.',
      'session-expired': 'Tu sesión expiró. Inicia sesión de nuevo.',
      'sound-created': 'Sonido añadido',
      'sound-updated': 'Sonido actualizado',
      'sound-save-failed': 'No se pudo guardar el sonido. Vuelve a intentarlo.',
      'sound-deleted': 'Sonido eliminado',
      'reorder-failed':
        'No se pudieron reordenar tus sonidos. Vuelve a intentarlo.',
      'sound-delete-failed':
        'No se pudo eliminar el sonido. Vuelve a intentarlo.',
      'clip-created': 'Clip guardado',
      'clip-updated': 'Clip actualizado',
      'clip-save-failed': 'No se pudo guardar el clip. Vuelve a intentarlo.',
      'clip-deleted': 'Clip eliminado',
      'clip-delete-failed': 'No se pudo eliminar el clip. Vuelve a intentarlo.',
      'delete-account-failed':
        'No se pudo eliminar la cuenta. Vuelve a intentarlo.',
      'profile-name-failed':
        'No se pudo guardar tu nombre. Vuelve a intentarlo.',
      'profile-photo-failed':
        'No se pudo cambiar tu foto. Vuelve a intentarlo.',
      'sound-too-large':
        'Este archivo es demasiado grande. Elige uno de menos de 20 MB.',
      'picture-too-large':
        'Esta imagen es demasiado grande. Elige una de menos de 5 MB.',
      'library-full':
        'Tu biblioteca está llena. Elimina un sonido para añadir otro.',
      'daily-limit':
        'Ya añadiste todos los sonidos que puedes hoy. Vuelve a intentarlo mañana.',
      'delete-account-reauth':
        'Cierra sesión, vuelve a iniciarla e inténtalo de nuevo.',
    },
  },
  zh: {
    errors: {
      title: '发生错误',
      message: '发生了意外错误。',
      retry: '重试',
    },
    app: {
      title: 'Sound Shaper',
      settings: '设置',
      soundEdit: '新建音频',
      soundEditExisting: '编辑音频',
    },
    common: {
      back: '返回',
      cancel: '取消',
      close: '关闭',
      retry: '重试',
      pickMedia: '选择插图',
    },
    welcome: {
      features: {
        library: {
          title: '你的音频，随你所愿',
          subtitle: '上传你已有的音频，按你喜欢的方式播放。',
        },
        shape: {
          title: '塑造声音',
          subtitle: '放慢、加速、调整音高。',
        },
        clip: {
          title: '剪辑最精彩的部分',
          subtitle: '标记一段音频最精彩的几秒，随时回到那里。',
        },
      },
      button: {
        google: {
          label: '使用 Google 继续',
          loadingLabel: '正在登录…',
        },
        apple: {
          label: '通过 Apple 继续',
          loadingLabel: '正在登录…',
        },
      },
      legal: {
        text: '继续即表示你同意 Sound Shaper 的{privacy}和{terms}。',
        privacy: '隐私政策',
        terms: '条款与条件',
      },
    },
    home: {
      addSound: '添加音频',
      addSoundFormat: '仅限 MP3 文件',
      error: {
        title: '无法载入你的音频',
        subtitle: '请检查网络连接后重试。',
      },
    },
    player: {
      title: '正在播放',
      position: '播放进度',
      positionValue: '{elapsed}，共 {total}',
      empty: '还没有音频',
      emptyHint: '添加一个音频即可开始收听。',
      play: '播放',
      pause: '暂停',
      next: '下一个音频',
      previous: '上一个音频',
      speed: '播放速度',
      keepPitch: '保持音高',
      keepPitchDescription: '在任何速度下都保持原始音高。',
      nextRoom: '隔壁房间',
      nextRoomDescription: '让声音听起来像从隔壁房间传来，隔着一堵墙。',
      echo: '回声',
      echoDescription: '添加一次短暂的重复，让声音响两次。',
      reverb: '混响',
      reverbDescription: '让声音置身于宽敞柔和的空间，余音在其后回荡。',
      bassBoost: '低音增强',
      bassBoostDescription: '提升低频，让声音更厚重、更响亮。',
      eightD: '8D 音频',
      eightDDescription: '让声音缓缓环绕你的头部。戴耳机效果最佳。',
      eightDLap: '每圈 {seconds} 秒',
      style: {
        title: '风格',
        intensity: '强度',
        description: '一步套用常见的改编效果。速度会跟随每个音频的节奏。',
        original: '原声',
        slowed: '慢速',
        ultraSlowed: '超慢速',
        spedUp: '加速',
      },
      autoDj: 'DJ Juan',
      autoDjDescription: '用 70 套跟随节拍的效果组合播放当前音频或整个资料库。',
      // DJ JUAN'S SCREEN. The sets' own names (`lib/autoDj/setLibrary.ts`)
      // are proper names, the same in every language.
      dj: {
        mode: { sound: '当前音频', all: '所有音频' },
        choose: '选择组合',
        idle: '轻点或在打击垫上滑动以选择。',
        readingSound: '正在读取音频…',
        readingLibrary: '正在读取资料库：{ready}/{total}',
        shuffle: '随机',
        stop: '停止',
        pad: '组合 {n}，{name}，{family}',
        inBars: '接下来：{n} 小节后{what}',
        inOneBar: '接下来：1 小节后{what}',
        inSeconds: '接下来：{n} 秒后{what}',
        cue: {
          intro: '前奏',
          verse: '主歌',
          build: '铺垫',
          peak: '高潮',
          break: '间歇',
          outro: '尾奏',
          restart: '重新开始',
          cut: '切换音频',
        },
        family: {
          slowed: '慢速',
          ultra: '超慢',
          spedUp: '加速',
          bass: '低音',
          space: '空间',
          orbit: '8D',
          echo: '回声',
        },
      },
      shape: {
        title: '塑形',
        custom: '自定',
        none: '无',
        pitchOff: '不保持音高',
        presets: '预置',
        alsoOn: '同时开启：{items}。',
        alsoOnItem: '{name}（{value}）',
        alsoOnSeparator: '、',
        tiles: {
          eq: '均衡',
          echo: '回声',
          reverb: '混响',
          bassBoost: '低音',
          eightD: '8D',
          nextRoom: '隔壁',
        },
        levels: {
          off: '关闭',
          low: '低',
          medium: '中',
          high: '高',
        },
      },
      menu: {
        edit: '编辑音频',
        editShort: '编辑',
      },
      eq: {
        title: '均衡器',
        hint: '左侧低音，右侧高音。',
        description:
          '每个滑块调节一个频段，低音在上，高音在下。预置只是一个起点。',
        presets: {
          flat: '平坦',
          bass: '低音',
          vocal: '人声',
          treble: '高音',
          warm: '温暖',
          bright: '明亮',
        },
      },
      clips: {
        title: '片段',
        new: '新建片段',
        edit: '编辑片段',
        editAction: '编辑',
        preview: '预览',
        saveClip: '存储',
        empty: '轻点+即可存储你最喜欢的部分。',
        none: '还没有片段',
        loadError: '无法载入片段',
        loadErrorHint: '请检查网络连接后重试。',
        noneSummary: '无',
        count: '已存储 {n} 个',
        playing: '正在播放',
        repeat: {
          label: '重复',
          off: '关闭',
          clip: '此片段',
          sound: '此音频的片段',
          all: '所有片段',
        },
        delete: '删除片段',
        deleteConfirm: {
          title: '删除此片段？',
          message: '此片段将被删除。此操作无法撤销。',
          confirm: '删除',
          cancel: '取消',
        },
        selection: '片段',
        startHandle: '片段起点',
        endHandle: '片段终点',
        skipBack: '后退{s}秒',
        skipForward: '前进{s}秒',
        waveformUnavailable: '无法加载波形。',
      },
    },
    soundEdit: {
      name: {
        label: '标题',
      },
      subtitle: {
        label: '副标题（可选）',
      },
      art: {
        add: '添加插图',
        change: '更换插图',
        remove: '移除插图',
      },
      save: '添加',
      saveExisting: '存储',
      delete: '删除音频',
      deleteConfirm: {
        title: '删除此音频？',
        message: '此音频及其文件将被删除。此操作无法撤销。',
        confirm: '删除',
        cancel: '取消',
      },
    },
    trophies: {
      title: '奖杯',
      locked: '未解锁',
      earned: '已获得',
      available: '可获得',
      unlocked: '奖杯已解锁',
      tier: {
        bronze: '青铜',
        silver: '白银',
        gold: '黄金',
        platinum: '白金',
      },
      items: {
        'first-sound': {
          description: '添加你的第一个音频。',
        },
        'first-shape': {
          description: '塑造一个音频：调整频段或速度。',
        },
        'first-clip': {
          description: '存储你的第一个片段。',
        },
        library: {
          description: '让音频库中保有 {count} 个音频。',
        },
        listening: {
          description: '累计聆听 {count} 分钟。',
        },
        'saved-clips': {
          description: '存储 {count} 个你自己的片段。',
        },
        platinum: {
          description: '获得其他所有奖杯。',
        },
      },
    },
    settings: {
      account: {
        sheetTitle: '账户',
        noName: '你的账户',
        summary: '账户信息和奖杯',
      },
      manageAccount: {
        infoTitle: '账户信息',
        name: '姓名',
        addName: '添加姓名',
        nameDialog: {
          title: '姓名',
          fieldLabel: '姓名',
          confirm: '存储',
          cancel: '取消',
        },
        photo: {
          add: '添加照片',
          change: '更换照片',
          remove: '移除照片',
          cancel: '取消',
        },
        email: '电子邮件',
        memberSince: '注册时间',
        deleteAccount: '删除账户',
        deleteAccountHint: '你的音频和片段将被永久删除。',
        deleteDialog: {
          title: '删除此账户？',
          message: '你的所有音频和片段将被永久删除。此操作无法撤销。',
          confirm: '删除',
          cancel: '取消',
          confirmTitle: '永久删除账户？',
          confirmMessage: '你的账户及其所有数据将被永久删除。',
          confirmCta: '删除账户',
        },
      },
      general: {
        title: '通用',
      },
      legal: {
        title: '法律信息',
      },
      language: {
        label: '语言',
        en: 'English',
        es: 'Español',
        zh: '中文',
      },
      theme: {
        label: '外观',
        light: '浅色',
        dark: '深色',
        system: '自动',
      },
      install: {
        label: '安装应用',
        title: '安装 Sound Shaper',
        ios: '在 Safari 浏览器中轻点“共享”，然后选择“添加到主屏幕”。',
        mac: '在 Safari 菜单栏中打开“文件”并选择“添加到程序坞…”，或使用 Chrome 安装。',
        done: '好',
      },
      signOut: '退出登录',
      signOutDialog: {
        title: '退出登录？',
        message: '你需要重新登录才能查看你的音频库。',
        cancel: '取消',
        confirm: '退出登录',
      },
      about: {
        title: '关于',
        appVersion: 'Sound Shaper 版本',
      },
    },
    widget: {
      library: {
        name: '资料库',
        description: '你的声音，轻点即可播放。',
        empty: '还没有声音',
      },
    },
    snackbar: {
      'google-sign-in-failed': '无法使用 Google 登录。请再试一次。',
      'apple-sign-in-failed': '无法通过 Apple 登录。请再试一次。',
      'sign-out-failed': '无法退出登录。请再试一次。',
      'session-expired': '你的会话已过期。请重新登录。',
      'sound-created': '音频已添加',
      'sound-updated': '音频已更新',
      'sound-save-failed': '无法存储音频。请再试一次。',
      'sound-deleted': '音频已删除',
      'reorder-failed': '无法重新排序音频。请再试一次。',
      'sound-delete-failed': '无法删除音频。请再试一次。',
      'clip-created': '片段已存储',
      'clip-updated': '片段已更新',
      'clip-save-failed': '无法存储片段。请再试一次。',
      'clip-deleted': '片段已删除',
      'clip-delete-failed': '无法删除片段。请再试一次。',
      'delete-account-failed': '无法删除账户。请再试一次。',
      'profile-name-failed': '无法存储你的姓名。请再试一次。',
      'profile-photo-failed': '无法更换你的照片。请再试一次。',
      'sound-too-large': '此文件过大。请选择小于 20 MB 的文件。',
      'picture-too-large': '此图片过大。请选择小于 5 MB 的图片。',
      'library-full': '你的音频库已满。删除一个音频后即可添加新的音频。',
      'daily-limit': '你今天添加的音频已达上限。请明天再试。',
      'delete-account-reauth': '请退出登录后重新登录，然后再尝试删除。',
    },
  },
} as const;

export type Locale = keyof typeof translations;
export const SUPPORTED_LOCALES: Locale[] = ['en', 'es', 'zh'];
