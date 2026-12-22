import type { Routine } from '../lib/hevyData';
import { Credits, EXAMPLES } from '../components';
import { Icon, Skeleton } from '../ui';

function initials(name: string) {
  return name.slice(0, 1).toUpperCase();
}

function routineSummary(r: Routine) {
  const sets = r.exercises.reduce((n, e) => n + e.sets.filter((s) => s.type !== 'warmup').length, 0);
  return `${r.exercises.length} exercise${r.exercises.length === 1 ? '' : 's'} · ${sets} set${sets === 1 ? '' : 's'}`;
}

export function Home(props: {
  name: string;
  pic: string | null;
  routines: Routine[] | null;
  routinesError: string | null;
  templatesState: 'loading' | 'ready' | 'error';
  inProgress: string | null;
  onResume: () => void;
  onEmpty: () => void;
  onRoutine: (r: Routine) => void;
  onSettings: () => void;
  onRetry: () => void;
  firstRun: boolean;
  onDismissHelp: () => void;
}) {
  return (
    <main className="screen home">
      <header className="topbar">
        <div className="who">
          {props.pic ? (
            <img src={props.pic} alt="" className="avatar" referrerPolicy="no-referrer" />
          ) : (
            <span className="avatar">{initials(props.name)}</span>
          )}
          <span>
            <small>Connected to Hevy</small>
            <b>{props.name}</b>
          </span>
        </div>
        <button className="icon-btn" onClick={props.onSettings} aria-label="Settings">
          <Icon name="settings" size={22} />
        </button>
      </header>

      {props.inProgress && (
        <button className="resume-card" onClick={props.onResume}>
          <span className="pulse-dot" aria-hidden="true" />
          <span>
            <small>Workout in progress</small>
            <b>{props.inProgress}</b>
          </span>
          <Icon name="chevron" />
        </button>
      )}

      {props.firstRun && (
        <section className="card guide">
          <h2>How it works</h2>
          <ol>
            <li>Start one of your Hevy routines. Its sets appear as a plan.</li>
            <li>
              After each set, <b>hold the mic</b> (or tap it once) and just say <b>“done”</b>. Did something else? Say it: “done, 8” or
              “85 kilos 6 reps”. Tapping a planned set works too.
            </li>
            <li>You see and hear what was logged. Wrong? Say “no, 9” or “undo”, or tap the set.</li>
            <li>
              Say “I'm done”, check the summary, tap <b>Save to Hevy</b>.
            </li>
          </ol>
          <div className="chips">
            {EXAMPLES.slice(0, 6).map((e) => (
              <span className="chip static" key={e}>
                “{e}”
              </span>
            ))}
          </div>
          <p className="hint small">Sets are stored on this phone until you save, so a lost connection never loses one.</p>
          <button className="btn primary" onClick={props.onDismissHelp}>
            Got it
          </button>
        </section>
      )}

      <section className="stack">
        <h2 className="section">Start a routine</h2>
        {props.routines === null && !props.routinesError && <Skeleton lines={3} />}
        {props.routinesError && (
          <div className="notice bad">
            <Icon name="alert" />
            <span>{props.routinesError}</span>
            <button className="btn quiet small" onClick={props.onRetry}>
              Retry
            </button>
          </div>
        )}
        {props.routines?.length === 0 && (
          <div className="empty">
            <Icon name="list" size={28} />
            <p>No routines in Hevy yet. Create one in the Hevy app, or start an empty workout.</p>
          </div>
        )}
        <ul className="routines">
          {props.routines?.map((r) => (
            <li key={r.id}>
              <button className="routine" onClick={() => props.onRoutine(r)}>
                <span className="routine-main">
                  <b>{r.title}</b>
                  <small>{routineSummary(r)}</small>
                  <span className="routine-list">{r.exercises.map((e) => e.title.replace(/\s*\((barbell|machine)\)/i, '')).join(' · ')}</span>
                </span>
                <span className="go" aria-hidden="true">
                  <Icon name="chevron" />
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <button className="btn secondary big" onClick={props.onEmpty}>
        <Icon name="plus" /> Empty workout
      </button>

      {props.templatesState === 'loading' && <p className="hint small center">Loading your Hevy exercise list…</p>}
      {props.templatesState === 'error' && (
        <div className="notice bad">
          <Icon name="alert" />
          <span>Couldn't load your exercise list from Hevy.</span>
          <button className="btn quiet small" onClick={props.onRetry}>
            Retry
          </button>
        </div>
      )}
      <Credits />
    </main>
  );
}
