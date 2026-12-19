import assert from "node:assert/strict";
import { POST } from "../app/api/banking-gate/route.ts";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.invalid";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test";
const user = { id: "sample" };
const active = [{ user_id: user.id, is_active: true }];
const original = globalThis.fetch;
async function check(identity, profiles, status = 204, allowed = "sample", token = "Bearer test") {
  process.env.MADAR_BANKING_USER_IDS = allowed;
  globalThis.fetch = async (url, options) => {
    assert.equal(url.origin, "https://test.invalid");
    assert.equal(options.headers.Authorization, token);
    const result = url.pathname === "/auth/v1/user" ? identity : profiles;
    if (result === null) throw Error("offline");
    return result === false ? new Response(null, { status: 401 }) : Response.json(result);
  };
  const response = await POST(new Request("https://portal.invalid", {headers:{authorization:token}}));
  assert.equal(response.status, status);
  assert.match(response.headers.get("cache-control"), /no-store/);
  if (status === 200) assert.equal((await response.json()).url, "https://madar-banking-lab.gritty-bard-2988.chatgpt.site/");
  else assert.equal(await response.text(), "");
}
try {
  await check(user,active,204,"");
  await check(user,active,204,"sample","");
  await check(false,active);
  await check(null,active);
  await check({...user,is_anonymous:true},active);
  await check(user,active,204,"sample2");
  await check(user,[]);
  await check(user,false);
  await check(user,[{...active[0],is_active:false}]);
  await check(user,[{...active[0],user_id:"other"}]);
  await check(user,active.concat(active));
  await check(user,active,200,"other, sample");
  console.log("12 gate checks passed");
} finally { globalThis.fetch = original; }
