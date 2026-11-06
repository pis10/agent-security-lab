import { Fragment } from "react";

function inline(text: string) {
  return text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/).map((part, index) => {
    if (part.startsWith("`") && part.endsWith("`"))
      return (
        <code key={index} className="rounded bg-black/5 px-1 font-mono text-[0.94em]">
          {part.slice(1, -1)}
        </code>
      );
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={index}>{part.slice(2, -2)}</strong>;
    return <Fragment key={index}>{part}</Fragment>;
  });
}

/**聊天只呈现常见的强调、行内代码和代码块，不执行 HTML 或生成可点击的外部链接。 */
export function MessageContent({ text }: { text: string }) {
  return (
    <div className="space-y-2 whitespace-pre-wrap break-words leading-6">
      {text.split(/(```[\s\S]*?```)/).map((part, index) => {
        if (part.startsWith("```")) {
          const code = part
            .slice(3, -3)
            .replace(/^[\w+-]*\n/, "")
            .replace(/\n$/, "");
          return (
            <pre
              key={index}
              className="overflow-x-auto whitespace-pre rounded-md bg-black/5 px-3 py-2 text-xs leading-5"
            >
              <code>{code}</code>
            </pre>
          );
        }
        return part ? <div key={index}>{inline(part.replace(/^#{1,6}\s+/gm, ""))}</div> : null;
      })}
    </div>
  );
}
