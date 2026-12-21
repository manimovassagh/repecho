import type { Settings } from '../../shared/types';
import { Credits, Toggle } from '../components';

export function SettingsView(props: {
  settings: Settings;
  onChange: (s: Settings) => void;
  onBack: () => void;
  onRefresh: () => void;
  onLogout: () => void;
  onHelp: () => void;
  name: string;
}) {
  const s = props.settings;
  const set = (patch: Partial<Settings>) => props.onChange({ ...s, ...patch });
  return (
    <main className="screen settings">
      <header className="bar">
        <button className="ghost" onClick={props.onBack}>
          ‹ Back
        </button>
        <div className="title">
          <b>Settings</b>
        </div>
        <span />
      </header>

      <div className="field">
        <span>Default weight unit (when you don't say one)</span>
        <div className="seg">
          {(['kg', 'lb'] as const).map((u) => (
            <button key={u} className={s.unit === u ? 'sel' : ''} onClick={() => set({ unit: u })}>
              {u}
            </button>
          ))}
        </div>
      </div>
      <Toggle
        label="Dumbbell weight = both dumbbells"
        hint='Say the weight of one dumbbell ("20 kilos"), log the total (40 kg) for dumbbell exercises.'
        checked={s.dumbbellTotal}
        onChange={(v) => set({ dumbbellTotal: v })}
      />
      <Toggle label="Speak confirmations" hint="Hear what was logged, without looking at the screen." checked={s.voiceFeedback} onChange={(v) => set({ voiceFeedback: v })} />
      <Toggle label="Keep screen on during workouts" checked={s.keepAwake} onChange={(v) => set({ keepAwake: v })} />

      <div className="stack">
        <button className="ghost" onClick={props.onHelp}>
          Show the quick guide again
        </button>
        <button className="ghost" onClick={props.onRefresh}>
          Reload exercises &amp; routines from Hevy
        </button>
        <button className="danger ghost" onClick={props.onLogout}>
          Disconnect Hevy ({props.name})
        </button>
      </div>
      <p className="hint small">
        Privacy: RepEcho has no database. Speech is turned into text by your browser's own speech service (Google in Chrome, Apple in Safari). Your Hevy login is kept in an encrypted cookie; your current workout is stored on this device until
        you save it. If enabled, sentences the built-in rules can't understand are sent to GitHub Models (an AI service) to be
        interpreted; RepEcho stores none of it. Your Hevy data is never sold or used to train models.
      </p>
      <Credits />
    </main>
  );
}
