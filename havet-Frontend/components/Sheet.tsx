"use client";

import { useEffect, useRef, type ReactNode } from "react";
import Icon from "./Icon";

/** Bottom sheet. Native <dialog> gives focus trapping and Esc-to-close for free. */
export default function Sheet({ title, closeLabel, onClose, children }: {
  title: string;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog ref={ref} className="sheet" aria-label={title} onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}>
      <div className="sheet-body">
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn" aria-label={closeLabel} onClick={() => ref.current?.close()}>
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
