import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: "ask_user",
    label: "Ask User",
    description: "Pause for a choice, free-text answer, or explicit approval.",
    promptSnippet:
      "Ask a blocking question or request explicit approval in a dialog",
    promptGuidelines: [
      "Use ask_user for blocking questions or approvals. For decisions with clear alternatives, supply options with short descriptions; the user can also type their own answer. If no dialog UI is available, ask in chat. If the user dismisses or declines, stop the work that required their input.",
    ],
    parameters: Type.Object({
      prompt: Type.String({
        minLength: 1,
        description: "The question or the specific action to approve",
      }),
      confirm: Type.Optional(
        Type.Boolean({
          description: "Require explicit yes/no approval; omit options",
        }),
      ),
      options: Type.Optional(
        Type.Array(
          Type.Object({
            label: Type.String({
              minLength: 1,
              description: "Short option label",
            }),
            description: Type.Optional(
              Type.String({ description: "What this choice means" }),
            ),
          }),
          {
            minItems: 2,
            maxItems: 4,
            description: "Choices; the user can also type an answer",
          },
        ),
      ),
    }),
    executionMode: "sequential",

    async execute(_id, { prompt, confirm, options }, signal, _onUpdate, ctx) {
      const reply = (text: string) => ({
        content: [{ type: "text" as const, text }],
        details: {},
      });

      const approvalReply = (approved: boolean) =>
        reply(
          approved
            ? "User approved the action."
            : "Approval not granted. Do not proceed.",
        );
      const answerReply = (answer?: string) =>
        reply(
          answer?.trim()
            ? `User answered: ${answer}`
            : "No answer given. Do not proceed without one.",
        );
      const noAnswer = () => (confirm ? approvalReply(false) : answerReply());

      if (signal?.aborted) return noAnswer();
      if (!ctx.hasUI)
        return reply(
          "No dialog UI is available. Ask in chat and wait for the user's reply.",
        );
      if (confirm)
        return approvalReply(
          await ctx.ui.confirm("Approval required", prompt, { signal }),
        );

      if (options?.length) {
        const labels = options.map(
          ({ label, description }, i) =>
            `${i + 1}. ${label}${description ? ` — ${description}` : ""}`,
        );
        const other = `${labels.length + 1}. Type your own answer`;
        const choice = await ctx.ui.select(prompt, [...labels, other], {
          signal,
        });
        if (signal?.aborted || choice === undefined) return noAnswer();
        if (choice !== other)
          return answerReply(options[labels.indexOf(choice)]?.label);
      }
      return answerReply(
        await ctx.ui.input(prompt, "Type your answer", { signal }),
      );
    },
  });
}
