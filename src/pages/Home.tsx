import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import Feed from "../components/Feed";
import { api } from "../api";
import type { VideoCard } from "../types";
import { useStore } from "../store";
import { ISearch } from "../icons";
import { Empty } from "../components/ui";

export default function Home({ active, bottomInset }: { active: boolean; bottomInset: number }) {
  const { toast, homeRefresh } = useStore();
  const [items, setItems] = useState<VideoCard[]>([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [batch, setBatch] = useState({ firstPage: 1, totalPages: 1, version: 0 });
  const [refreshing, setRefreshing] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const loadingRef = useRef(false);

  const load = useCallback(async (p: number, replace = false) => {
    if (loadingRef.current || (!replace && done)) return;
    loadingRef.current = true;
    setLoading(true);
    setRefreshing(replace);
    setError("");
    try {
      const res = await api.feed(p, 10);
      const list = res?.items || [];
      if (replace) {
        setItems(list);
        setBatch((prev) => ({
          firstPage: p,
          totalPages: res?.pagination?.pages ?? 1,
          version: prev.version + 1,
        }));
      } else {
        setItems((prev) => {
          const seen = new Set(prev.map((x) => x.id));
          return [...prev, ...list.filter((x) => !seen.has(x.id))];
        });
      }
      setPage(p);
      setDone(!list.length || Boolean(res?.pagination && p >= res.pagination.pages));
    } catch (e) {
      const message = (e as Error).message || "加载失败";
      setError(message);
      toast(message, "info");
    } finally {
      loadingRef.current = false;
      setLoading(false);
      setRefreshing(false);
    }
  }, [done, toast]);

  const loadBatch = useEffectEvent((refresh: boolean) => {
    const nextPage = refresh && batch.firstPage < batch.totalPages ? batch.firstPage + 1 : 1;
    void load(nextPage, true);
  });

  useEffect(() => {
    loadBatch(homeRefresh > 0);
  }, [homeRefresh]);

  const ids = items.map((v) => v.id);

  return (
    <div className="absolute inset-0 bg-black">
      {items.length ? (
        <Feed key={batch.version} videoIds={ids} mode="home" active={active} bottomInset={bottomInset}
          onNearEnd={() => { if (!loading && !done) load(page + 1); }} />
      ) : !loading && error ? (
        <div className="absolute inset-0 flex items-center justify-center bg-bg">
          <Empty icon={<ISearch size={26} />} title="首页加载失败" sub={error} action="重试" onAction={() => void load(1, true)} />
        </div>
      ) : !loading && done ? (
        <div className="absolute inset-0 flex items-center justify-center bg-bg"><Empty icon={<ISearch size={26} />} title="暂无视频" /></div>
      ) : (
        <div className="absolute inset-0 flex items-center justify-center"><div className="w-9 h-9 spinner" /></div>
      )}
      {refreshing && items.length > 0 && (
        <div role="status" aria-label="正在刷新首页推荐" className="pointer-events-none absolute inset-x-0 top-[var(--sat,12px)] z-10 flex justify-center">
          <div className="w-6 h-6 spinner" />
        </div>
      )}
    </div>
  );
}
