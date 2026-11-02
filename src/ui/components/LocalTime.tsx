"use client";
import { useEffect, useState } from "react";

/**按浏览器时区显示。服务端渲染时留空：容器与浏览器时区不同会导致水合不一致。 */
export function LocalTime({ ts }: { ts: number }) {
  const [text, setText] = useState("");
  useEffect(() => {
    setText(new Date(ts * 1000).toLocaleString("zh-CN", { hour12: false }));
  }, [ts]);
  return <time>{text}</time>;
}
