"use client";

export default function PageError() {
  return (
    <main className="head" role="alert">
      <div className="head-text">
        <h1 className="title">Something went wrong.</h1>
        <p className="muted">This page did not load in time. It usually does on a second try.</p>
        <p><button type="button" className="btn-big" onClick={() => location.reload()}>Try again</button></p>
      </div>
    </main>
  );
}
