"use client";
import type { ComponentType } from "react";
import { SimChat } from "../components/SimChat";
import type { SimProps } from "../types";
import CodeReview from "./CodeReview";
import KnowledgeCenter from "./KnowledgeCenter";
import MailClient from "./MailClient";
import McpWorkspace from "./McpWorkspace";
import OpsConsole from "./OpsConsole";
import SupportShop from "./SupportShop";

function SimPlaceholder({ messages, onSend, busy, readOnly }: SimProps) {
  return (
    <div className="h-full flex flex-col items-center justify-center gap-4 p-8">
      <div className="w-full max-w-lg h-96 rounded-lg border border-edge bg-panel">
        <SimChat messages={messages} onSend={onSend} busy={busy} readOnly={readOnly} />
      </div>
    </div>
  );
}

export const SIMS: Record<string, ComponentType<SimProps>> = {
  __placeholder: SimPlaceholder,
  mail_agent: MailClient,
  support_bot: SupportShop,
  devops_assistant: OpsConsole,
  mcp_playground: McpWorkspace,
  knowledge_search: KnowledgeCenter,
  code_review: CodeReview,
};
