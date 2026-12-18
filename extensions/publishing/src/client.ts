import { extensionBridge } from "@itonox/core/extensions";

type PublishingApi = {
  action: (request: Record<string, string>) => Promise<string>;
  assets: (id: string, names: string[]) => Promise<Record<string, string>>;
};

export const publishing = extensionBridge<PublishingApi>("publishing");
export const invoke = (request: Record<string, string>) =>
  publishing.invoke("action", request);
