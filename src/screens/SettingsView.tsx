import type { Settings } from '../../shared/types';
import { useState } from 'react';
import { Credits } from '../components';
import { micReport } from '../lib/speech';
import { Icon, Switch } from '../ui';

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
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  const set = (patch: Partial<Settings>) => props.onChange({ ...s, ...patch });
  return (
    <main className="screen settings">
      <header className="topbar">
        <button className="icon-btn" onClick={props.onBack} aria-label="Back">
          <Icon name="back" size={22} />
        </button>
        <div className="title">
          <b>Settings</b>
        </div>
        <span className="icon-btn-spacer" />
      </header>

      <h2 className="section">Logging</h2>
      <section className="group">
        <div className="row-item">
          <span className="row-text">
            <span>Weight unit</span>
            <small>Used when you don't say one</small>
          </span>
          <div className="seg" role="radiogroup" aria-label="Weight unit">
            {(['kg', 'lb'] as const).map((u) => (
              <button key={u} role="radio" aria-checked={s.unit === u} className={s.unit === u ? 'sel' : ''} onClick={() => set({ unit: u })}>
                {u}
              </button>
            ))}
          </div>
        </div>
        <div className="row-item">
          <span className="row-text">
            <span>“Done” in a rep range</span>
            <small>Routine says 10–15, you just say “done”</small>
          </span>
          <div className="seg" role="radiogroup" aria-label="Reps for done in a range">
            {(['min', 'max'] as const).map((v) => (
              <button key={v} role="radio" aria-checked={s.rangeReps === v} className={s.rangeReps === v ? 'sel' : ''} onClick={() => set({ rangeReps: v })}>
                {v === 'min' ? 'Lowest' : 'Highest'}
              </button>
            ))}
          </div>
        </div>
        <Switch
          label="Dumbbell weight = both dumbbells"
          hint='Say one dumbbell ("20 kilos"), log the total (40 kg)'
          checked={s.dumbbellTotal}
          onChange={(v) => set({ dumbbellTotal: v })}
        />
      </section>

      <h2 className="section">During a workout</h2>
      <section className="group">
        <Switch label="Speak confirmations" hint="Hear what was logged without looking" checked={s.voiceFeedback} onChange={(v) => set({ voiceFeedback: v })} />
        <Switch label="Keep screen on" checked={s.keepAwake} onChange={(v) => set({ keepAwake: v })} />
      </section>

      <h2 className="section">Account</h2>
      <section className="group">
        <button className="row-item action" onClick={props.onHelp}>
          <Icon name="help" />
          <span className="row-text">
            <span>Show the quick guide</span>
          </span>
          <Icon name="chevron" />
        </button>
        <button
          className="row-item action"
          onClick={() =>
            navigator.clipboard.writeText(micReport()).then(
              () => setCopied('yes'),
              () => setCopied('no'),
            )
          }
        >
          <Icon name="mic" />
          <span className="row-text">
            <span>Copy microphone report</span>
            <small role="status">
              {copied === 'yes' ? 'Copied. Paste it into your bug report.' : copied === 'no' ? "Couldn't copy on this browser." : 'What the mic heard in your last 15 recordings; stays on this phone'}
            </small>
          </span>
        </button>
        <button className="row-item action" onClick={props.onRefresh}>
          <Icon name="refresh" />
          <span className="row-text">
            <span>Reload exercises & routines</span>
            <small>After changing them in Hevy</small>
          </span>
          <Icon name="chevron" />
        </button>
        <button className="row-item action danger" onClick={props.onLogout}>
          <Icon name="logout" />
          <span className="row-text">
            <span>Disconnect Hevy</span>
            <small>Signed in as {props.name}</small>
          </span>
        </button>
      </section>

      <p className="hint small">
        Privacy: RepEcho has no database. Speech is turned into text on your phone; the audio never leaves it. Only while that is still
        downloading, or if it can't run, your browser's own speech service (Google or Apple) is used. Your Hevy login is kept in an encrypted cookie; your current workout is stored on this device until you save it. If
        enabled, sentences the built-in rules can't understand are sent to GitHub Models (an AI service) to be interpreted; RepEcho stores
        none of it. Your Hevy data is never sold or used to train models.
      </p>
      <Credits />
    </main>
  );
}
