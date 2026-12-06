"use client";

import { useCallback, useEffect, useRef } from "react";

/** This close to the end counts as being there. */
const NEAR_PX = 48;

/**
 * Keeps a scrolling list at its end while what is in it grows, the way a chat does: also between two updates, while a
 * text is written out. Whoever scrolls up to read is left alone until they are back at the end, or `stick` is called
 * (a message was sent). The list's first child is what grows.
 */
export function useStickToBottom<T extends HTMLElement>() {
  const scroller = useRef<T>(null);
  const stuck = useRef(true);

  useEffect(() => {
    const list = scroller.current;
    const content = list?.firstElementChild;
    if (!list || !content) return;
    const follow = () => {
      if (stuck.current) list.scrollTop = list.scrollHeight;
    };
    const onScroll = () => {
      stuck.current = list.scrollHeight - list.scrollTop - list.clientHeight < NEAR_PX;
    };
    const observer = new ResizeObserver(follow);
    observer.observe(content);
    observer.observe(list);
    list.addEventListener("scroll", onScroll, { passive: true });
    follow();
    return () => {
      observer.disconnect();
      list.removeEventListener("scroll", onScroll);
    };
  }, []);

  const stick = useCallback(() => {
    stuck.current = true;
    const list = scroller.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, []);

  return { scroller, stick };
}
