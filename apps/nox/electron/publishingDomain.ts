/** The one-use API token stays out of the stored Worker connection. */
export async function connectDomain(
  { account, zone, hostname, token }: Record<string, string>,
  endpoint: string,
) {
  if (
    ![account, zone].every((id) => /^[a-f0-9]{32}$/.test(id)) ||
    !/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(hostname)
  )
    throw Error("Check account ID, zone ID and hostname.");
  const worker = new URL(endpoint).hostname;
  if (!/^[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(worker))
    throw Error("Connect using the workers.dev address first.");
  async function api(route: string, body?: object) {
    const response = await fetch(
      "https://api.cloudflare.com/client/v4/" + route,
      {
        method: body ? "PUT" : "GET",
        redirect: "error",
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      },
    );
    const data = (await response.json()) as {
      success: boolean;
      result: unknown[];
      errors?: { message: string }[];
    };
    if (!response.ok || !data.success)
      throw Error(data.errors?.[0]?.message || "Cloudflare request failed");
    return data.result;
  }
  const route = "accounts/" + account + "/workers/domains";
  const records = await api("zones/" + zone + "/dns_records?name=" + hostname);
  if (records.length)
    throw Error(
      "Hostname already has DNS records. Choose an unused subdomain.",
    );
  await api(route, {
    hostname,
    zone_id: zone,
    service: worker.split(".")[0],
    environment: "production",
  });
  return "Domain attached. Wait for HTTPS activation before publishing.";
}
