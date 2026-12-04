import Anthropic from "@anthropic-ai/sdk";

export function makeCallModel(env) {
  let client = null;
  return (params) => {
    if (!client) {
      client = new Anthropic({
        apiKey: env.ANTHROPIC_API_KEY,
        baseURL: env.ANTHROPIC_BASE_URL || undefined,
        maxRetries: 1,
        timeout: 300000,
      });
    }
    return client.beta.messages.create(params);
  };
}
