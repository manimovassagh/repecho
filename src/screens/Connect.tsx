import { Credits } from '../components';

const ERRORS: Record<string, string> = {
  denied: 'You declined access in Hevy. RepEcho needs it to save your workouts.',
  state_mismatch: 'The login link expired. Please try again.',
  token_failed: "Hevy didn't accept the login. Please try again.",
  missing_code: 'Hevy returned no login code. Please try again.',
  hevy_error: 'Hevy reported an error. Please try again.',
};

export function Connect({ error }: { error: string | null }) {
  return (
    <main className="screen connect">
      <div className="hero">
        <div className="logo" aria-hidden="true">
          <img src="/icon.svg" alt="" width="72" height="72" />
        </div>
        <h1>RepEcho</h1>
        <p className="tagline">Say your sets. They land in Hevy.</p>
      </div>
      <ol className="steps">
        <li>
          <b>Connect</b> your Hevy account (one tap, no password shared with us).
        </li>
        <li>
          <b>Talk</b> between sets: “bench press, 60 kilos, 10 reps”, “same again”, “no, 9”.
        </li>
        <li>
          <b>Review &amp; save</b>: the whole workout is posted to Hevy when you finish.
        </li>
      </ol>
      {error && <div className="err">{ERRORS[error] ?? 'Login failed. Please try again.'}</div>}
      <a className="btn primary big" href="/api/auth/login">
        Connect Hevy
      </a>
      <p className="hint small">
        RepEcho sees your Hevy username and picture, reads your exercises and routines, and adds only the workouts you confirm. It never
        changes or deletes your existing workouts. No account, no database: your Hevy login stays in an encrypted cookie on this device.
        Works with free and Pro Hevy accounts.
      </p>
      <Credits />
    </main>
  );
}
