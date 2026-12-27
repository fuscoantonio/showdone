import { APP_NAME } from "@/lib/name";
import { safeNext } from "@/lib/session";
import { Mark } from "@/components/Icons";

export const metadata = { title: "Sign in" };

/* the team's shared password; a plain form, so it works before any script loads */
export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const said = sp.wait ? "Too many tries. Wait a few minutes and try again."
    : sp.wrong ? "That is not the password." : "";
  return (
    <main className="login">
      <form className="login-box" method="post" action="/api/login">
        <h1 className="login-brand"><span className="brand-mark"><Mark /></span>{APP_NAME || "Sign in"}</h1>
        <label htmlFor="login-password">Password</label>
        <input id="login-password" name="password" type="password" autoComplete="current-password" required autoFocus />
        <input type="hidden" name="next" value={safeNext(sp.next)} />
        {said && <p className="login-said" role="alert">{said}</p>}
        <button type="submit" className="btn-big">Sign in</button>
      </form>
    </main>
  );
}
