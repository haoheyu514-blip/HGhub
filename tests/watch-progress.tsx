import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import Feed from "../src/components/Feed";
import Profile from "../src/pages/Profile";
import { AppProvider, useStore } from "../src/store";
import "../src/index.css";

const params = new URLSearchParams(location.search);
const directIds = (params.get("feed") ?? "").split(",").filter(Boolean).map(Number);
const fixture = {
  details: [] as number[],
  plays: [] as { id: number; ep: number }[],
  pending: 0,
  maxPending: 0,
};

Object.assign(window, {
  watchProgressFixture: fixture,
  __TAURI_INTERNALS__: {
    async invoke(cmd: string, args: Record<string, unknown> = {}) {
      if (cmd === "app_boot") return { user: null, logged_in: false, base: "https://fixture.invalid" };
      if (cmd === "debug_log") return;
      const id = Number(args.id);
      if (cmd === "api_video") {
        fixture.details.push(id);
        fixture.maxPending = Math.max(fixture.maxPending, ++fixture.pending);
        await new Promise((resolve) => setTimeout(resolve, 15 + id % 6 * 10));
        fixture.pending--;
        if (id === 13) throw new Error("测试：详情不可用");
        return {
          id, title: `测试短剧 ${id}`, cover: "",
          episodes: (id === 3 ? [1, 2] : [1, 2, 3]).map((ep_num) => ({ ep_num, title: `第 ${ep_num} 集` })),
        };
      }
      if (cmd === "api_play") {
        fixture.plays.push({ id, ep: Number(args.ep) });
        return { video_url: "http://hg.localhost/seg?u=watch-progress-fixture.mp4" };
      }
      throw new Error(`意外的 IPC 请求 ${cmd}`);
    },
  },
});

function Fixture() {
  const { stack, push, pop } = useStore();
  const page = stack.at(-1);
  return <>
    <div style={{ position: "relative", width: 650, height: 600 }}>
      {page?.kind === "feed" ? <>
        <Feed videoIds={page.videoIds} startIndex={page.index} startEp={page.startEp}
          startTime={page.startTime} mode="context" active bottomInset={0} />
        <button style={{ position: "absolute", zIndex: 100, right: 0, top: 0 }} onClick={pop}>退出测试播放器</button>
      </> : <Profile wide />}
    </div>
    {!page && directIds.length > 0 && <button onClick={() => push({
      kind: "feed", videoIds: directIds, index: 0, title: "测试入口",
    })}>打开测试播放器</button>}
  </>;
}

createRoot(document.querySelector("#root")!).render(<StrictMode><AppProvider><Fixture /></AppProvider></StrictMode>);
