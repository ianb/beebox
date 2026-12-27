// # Settings of one browser on one device
//
// A value from a closed list, kept by the browser. A page address can set one
// that names a parameter.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { createDeviceSetting } from "../../src/lib/device-settings.js";

function memoryStorage(initial: Record<string, string>) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

function focusSetting(storage: () => ReturnType<typeof memoryStorage>) {
  return createDeviceSetting({ key: "k", values: ["on", "off"], initial: "on", urlParam: "focus", storage });
}

void test("a page address sets the value, and it stays without the address", async (t) => {
  const storage = memoryStorage({});
  focusSetting(() => storage).adoptFromSearch("?x=1&focus=off");
  const nextLoad = focusSetting(() => storage);
  nextLoad.adoptFromSearch("");
  t.check(nextLoad.get(), "off");
});

void test("an unknown value changes nothing, in the address or in storage", async (t) => {
  const setting = focusSetting(() => memoryStorage({ k: "sideways" }));
  t.check(setting.get(), "on");
  const kept = memoryStorage({ k: "off" });
  focusSetting(() => kept).adoptFromSearch("?focus=maybe");
  t.check(focusSetting(() => kept).get(), "off");
});

void test("refused storage reads as the initial value and reports the failed set", async (t) => {
  const setting = focusSetting(() => { throw new Error("blocked"); });
  t.check(setting.get(), "on");
  t.check(setting.set("off"), false);
});
