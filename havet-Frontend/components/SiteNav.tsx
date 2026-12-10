"use client";

import { useEffect, useRef, useState } from "react";

function Logo() {
  return (
    <a className="logo" href="/" aria-label="Havet AI home">
      <svg width="26" height="30" viewBox="0 0 26 30" aria-hidden="true">
        {/* tall bar with dot on top */}
        <circle cx="4" cy="3.6" r="3.2" fill="#0B4A38" />
        <rect x="1" y="10" width="6" height="19" rx="3" fill="#0B4A38" />
        {/* shorter bar + base dot */}
        <rect x="11" y="17" width="6" height="12" rx="3" fill="#1A9F76" />
        <circle cx="23" cy="26" r="3" fill="#1A9F76" />
      </svg>
      <span className="wordmark">havet <em>AI</em></span>
    </a>
  );
}

export default function SiteNav() {
  const [open, setOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };

    const handleResize = () => {
      if (window.innerWidth >= 1024) setOpen(false);
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleResize);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleResize);
    };
  }, [open]);

  const close = () => setOpen(false);

  return (
    <header className="site" ref={headerRef}>
      <nav aria-label="Main">
        <Logo />
        <button
          type="button"
          className="nav-toggle"
          aria-label={open ? "Close navigation menu" : "Open navigation menu"}
          aria-expanded={open}
          aria-controls="main-nav-links"
          onClick={() => setOpen((v) => !v)}
        >
          {open ? (
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          ) : (
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          )}
        </button>
        <div id="main-nav-links" className={open ? "links open" : "links"}>
          <a href="#" onClick={close}>Products</a>
          <a href="#" onClick={close}>Solutions</a>
          <a href="#" onClick={close}>Industries</a>
          <a href="#" onClick={close}>Resources</a>
        </div>
      </nav>
    </header>
  );
}
