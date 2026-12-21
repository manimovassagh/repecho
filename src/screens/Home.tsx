import type { Routine } from '../lib/hevyData';
import { Credits, EXAMPLES, Spinner } from '../components';

export function Home(props: {
  name: string;
  pic: string | null;
  routines: Routine[] | null;
  routinesError: string | null;
  templatesState: 'loading' | 'ready' | 'error';
  onEmpty: () => void;
  onRoutine: (r: Routine) => void;
  onSettings: () => void;
  onRetry: () => void;
  firstRun: boolean;
  onDismissHelp: () => void;
}) {
  return (
    <main className="screen home">
      <header className="bar">
        <div className="who">
          {props.pic ? <img src={props.pic} alt="" className="avatar" referrerPolicy="no-referrer" /> : <div className="avatar" />}
          <span>Hi, {props.name}</span>
        </div>
        <button className="ghost" onClick={props.onSettings} aria-label="Settings">
          ⚙︎ Settings
        </button>
      </header>

      {props.firstRun && (
        <section className="card help">
          <h2>How it works (30 seconds)</h2>
          <ol>
            <li>Start an empty workout or one of your Hevy routines.</li>
            <li>
              After each set, <b>hold the mic</b> and say it (or tap it once and speak; it stops after a short pause). Examples:
              <ul className="examples">
                {EXAMPLES.slice(0, 6).map((e) => (
                  <li key={e}>“{e}”</li>
                ))}
              </ul>
            </li>
            <li>You hear and see what was logged. Wrong? Say “no, 9” or “undo”, or tap the set to edit.</li>
            <li>
              Say “I'm done” → check the review screen → <b>Save to Hevy</b>.
            </li>
          </ol>
          <p className="hint small">Your sets are stored on this phone until you save, so a lost connection never loses a set.</p>
          <button className="primary" onClick={props.onDismissHelp}>
            Got it
          </button>
        </section>
      )}

      <button className="btn primary big" onClick={props.onEmpty}>
        Start empty workout
      </button>

      {props.templatesState === 'loading' && (
        <p className="hint small">
          <Spinner /> Loading your Hevy exercise list (first time only)…
        </p>
      )}
      {props.templatesState === 'error' && (
        <div className="err small">
          Couldn't load your exercise list from Hevy. <button className="link" onClick={props.onRetry}>Retry</button>
        </div>
      )}

      <section>
        <h2 className="section">Your routines</h2>
        {props.routines === null && !props.routinesError && (
          <p className="hint">
            <Spinner /> Loading…
          </p>
        )}
        {props.routinesError && (
          <div className="err small">
            {props.routinesError} <button className="link" onClick={props.onRetry}>Retry</button>
          </div>
        )}
        {props.routines?.length === 0 && <p className="hint">No routines in Hevy yet. An empty workout works great too.</p>}
        <ul className="routines">
          {props.routines?.map((r) => (
            <li key={r.id}>
              <button onClick={() => props.onRoutine(r)}>
                <b>{r.title}</b>
                <small>{r.exercises.map((e) => e.title.replace(/\s*\((barbell|machine)\)/i, '')).join(' · ')}</small>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <Credits />
    </main>
  );
}
