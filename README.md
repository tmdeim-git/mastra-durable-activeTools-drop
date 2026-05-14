# Minimal repro — DurableAgent drops `options.activeTools`

Reproduces: `@mastra/core/agent/durable/preparation.ts` and
`@mastra/core/agent/durable/utils/serialize-state.ts` (`serializeDurableOptions`)
use explicit allowlists when forwarding `AgentExecutionOptions` into the durable
workflow. `activeTools` is absent from both allowlists, so passing
`durable.stream(messages, { activeTools: [...] })` has no effect — the outbound
`tools[]` array contains every tool in the agent's registry regardless of what
the caller passed.

`activeTools` is documented on `AgentExecutionOptions` and works correctly on
the non-durable `Agent.stream` path via `prepareToolsAndToolChoice` (filters
`tools` by name membership in `activeTools`). In the durable path the value
never reaches that filter.

This is the same family as
[#16514](https://github.com/mastra-ai/mastra/issues/16514) (`Agent.instructions`
single-object drop) and the same root cause as the documented `onStepFinish` /
`tracingOptions` drops in `serializeDurableOptions`.

No LLM call is made by this repro. We invoke `prepareForDurableExecution`
directly and inspect `workflowInput.options.activeTools`; the bug surfaces in
the preparation step itself, so no API key or network access is needed.

## Run

```sh
npm install
npm run repro
```

## Expected output on `@mastra/core@1.32.1`

```
[no activeTools (control)]            ✅ YES
[activeTools: ["tool_a"]]             ❌ NO (BUG)
[activeTools: ["tool_a", "tool_b"]]   ❌ NO (BUG)
[activeTools: [] (empty)]             ❌ NO (BUG)
```

The three `❌ NO (BUG)` lines are the bug: `workflowInput.options.activeTools`
is `undefined` instead of the array that was passed. With the proposed
three-site fix applied, all four cases return ✅.

## Three-site fix verified locally

Two of the three sites are exercised by `prepareForDurableExecution` (this
repro's entry point) — the inline `options:` object that builds
`workflowInput`, and the `serializeDurableOptions` mapper. The third site
sits downstream in `createDurableLLMExecutionStep`'s call to `execute(...)`;
without it, even a fully-serialized `execOptions.activeTools` never reaches
`prepareToolsAndToolChoice`, so the LLM still sees every tool.

```diff
// packages/core/src/agent/durable/preparation.ts
     options: {
       maxSteps: execOptions?.maxSteps,
       toolChoice: execOptions?.toolChoice as any,
+      activeTools: execOptions?.activeTools,
       temperature: execOptions?.modelSettings?.temperature,
```

```diff
// packages/core/src/agent/durable/utils/serialize-state.ts
function serializeDurableOptions(options) {
  // ...
  return {
    maxSteps: options.maxSteps,
    toolChoice: serializedToolChoice,
+   activeTools: options.activeTools,
    temperature: options.temperature,
```

```diff
// packages/core/src/agent/durable/workflows/steps/llm-execution.ts
            const modelResult = execute({
              runId,
              model: currentModel,
              inputMessages,
              tools: currentTools,
              toolChoice: currentToolChoice,
+             activeTools: execOptions.activeTools,
              options: { abortSignal: executionAbortSignal },
```

The receiving end (`execute` → `prepareToolsAndToolChoice`) already accepts
and uses `activeTools` — no further plumbing is needed.
