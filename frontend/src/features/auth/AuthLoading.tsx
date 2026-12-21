import { Loading } from "../../components/Loading";

/** The session check. The first request after a quiet spell can hit a Render cold start. */
export function AuthLoading() {
  return (
    <Loading
      label="Checking your session…"
      slowMessage="Waking up the server. This can take up to a minute."
    />
  );
}
