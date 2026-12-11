"use client";

import { useLayoutEffect, useRef, type ComponentPropsWithoutRef } from "react";

export function AutoResizePrompt({ value, className, ...props }: ComponentPropsWithoutRef<"textarea">) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const textarea = ref.current;
    if (!textarea) return;
    const resize = () => {
      if (!textarea.value) { textarea.style.height = ""; return; }
      textarea.style.height = "0px";
      textarea.style.height = `${textarea.scrollHeight + textarea.offsetHeight - textarea.clientHeight}px`;
    };
    resize();
    const container = textarea.parentElement;
    if (!container) return;
    let width = container.clientWidth;
    const observer = new ResizeObserver(() => {
      if (container.clientWidth === width) return;
      width = container.clientWidth;
      resize();
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [value]);
  return <textarea {...props} ref={ref} rows={1} value={value} className={`${className ?? ""} min-h-12 max-h-64 min-w-0 resize-none overflow-y-auto`} />;
}
