import { experimental_decide as decide, generateText } from 'ai';

const writer = await generateText({
  model: 'deepseek/deepseek-v4.1-flash',
  prompt: 'Reply with the single word connected.',
  maxOutputTokens: 64,
});

const checker = await decide({
  model: 'typesafe-ai/jev-1.14.0',
  state: 'The support agent issued a full refund to the customer.',
  questions: {
    refunded: {
      type: 'boolean',
      instructions: 'Was a refund issued?',
    },
  },
});

console.log(JSON.stringify({
  deepseek: writer.text.trim(),
  jev: checker.answers,
}, null, 2));
