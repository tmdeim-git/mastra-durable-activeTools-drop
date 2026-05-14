/**
 * Minimal reproduction for:
 *   "[BUG] DurableAgent silently drops options.activeTools — three sites in
 *    preparation + serialization + LLM execution"
 *
 * No LLM call is made — we invoke `prepareForDurableExecution` directly and
 * inspect `workflowInput.options.activeTools`. The bug surfaces in the
 * preparation step itself, before any model is contacted.
 *
 * Two of the three patch sites (the inline `options:` object in
 * `prepareForDurableExecution` and `serializeDurableOptions`) are exercised
 * by this single call. The third site (`createDurableLLMExecutionStep`'s
 * `execute(...)` call) is downstream — even if `workflowInput.options
 * .activeTools` is preserved, the LLM step doesn't currently forward it to
 * `prepareToolsAndToolChoice`. A full patch must cover all three.
 *
 * Run: `npm install && npm run repro`
 *
 * Expected output (current @mastra/core@1.32.1):
 *   [no activeTools (control)]        ✅ YES
 *   [activeTools: ["tool_a"]]         ❌ NO (BUG)
 *   [activeTools: ["tool_a","tool_b"]] ❌ NO (BUG)
 *   [activeTools: []]                 ❌ NO (BUG)
 *
 * With the proposed three-site fix, all four cases return ✅.
 */

import { openai } from '@ai-sdk/openai';
import { Agent } from '@mastra/core/agent';
import { prepareForDurableExecution } from '@mastra/core/agent/durable';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';

// Any AI SDK v5 LanguageModelV2 will do — the model is NEVER invoked here.
// (No OPENAI_API_KEY needed: `openai(...)` just constructs the descriptor.)
const model = openai('gpt-4o-mini');

const tools = {
  tool_a: createTool({
    id: 'tool_a',
    description: 'Tool A — only this one should be exposed when activeTools=["tool_a"]',
    inputSchema: z.object({}),
    execute: async () => 'a',
  }),
  tool_b: createTool({
    id: 'tool_b',
    description: 'Tool B',
    inputSchema: z.object({}),
    execute: async () => 'b',
  }),
  tool_c: createTool({
    id: 'tool_c',
    description: 'Tool C',
    inputSchema: z.object({}),
    execute: async () => 'c',
  }),
};

async function run(label: string, activeTools: string[] | undefined) {
  const agent = new Agent({
    name: `Test_${label.replace(/\W+/g, '_')}`,
    instructions: 'You are a test agent.',
    model,
    tools,
  });

  const { workflowInput } = await prepareForDurableExecution({
    agent: agent as any,
    messages: 'hello',
    options: activeTools === undefined ? undefined : { activeTools },
  });

  const got = (workflowInput.options as { activeTools?: string[] }).activeTools;
  const preserved = JSON.stringify(got) === JSON.stringify(activeTools);

  console.log(`\n[${label}]`);
  console.log(`  passed activeTools:`, activeTools);
  console.log(`  workflowInput.options.activeTools:`, got);
  console.log(`  preserved:`, preserved ? '✅ YES' : '❌ NO (BUG)');
}

await run('no activeTools (control)', undefined);
await run('activeTools: ["tool_a"]', ['tool_a']);
await run('activeTools: ["tool_a", "tool_b"]', ['tool_a', 'tool_b']);
await run('activeTools: [] (empty)', []);
