import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: "ask_user",
    label: "Ask User",
    description: "Pause for a free-text answer or explicit yes/no approval.",
    promptSnippet: "Ask a blocking question or request explicit approval in a dialog",
    promptGuidelines: [
      "When you need the user's answer or approval before proceeding, use ask_user instead of asking in chat. If no dialog UI is available, ask in chat. If the user dismisses or declines, stop the work that required their input.",
    ],
    parameters: Type.Object({
      prompt: Type.String({ minLength: 1, description: "The question or the specific action to approve" }),
      confirm: Type.Optional(Type.Boolean({ description: "Require explicit yes/no approval instead of a text answer" })),
    }),
    executionMode: "sequential",

    async execute(_id, { prompt, confirm }, signal, _onUpdate, ctx) {
      const reply = (text: string) => ({ content: [{ type: "text" as const, text }], details: {} });

      if (!ctx.hasUI) return reply("No dialog UI is available. Ask in chat and wait for the user's reply.");

      if (confirm) {
        const approved = await ctx.ui.confirm("Approval required", prompt, { signal });
        return reply(approved ? "User approved the action." : "Approval not granted. Do not proceed.");
      }

      const answer = await ctx.ui.input(prompt, "Type your answer", { signal });
      return reply(answer?.trim() ? `User answered: ${answer}` : "No answer given. Do not proceed without one.");
    },
  });
}
