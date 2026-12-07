"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { useUserStore } from "@/stores/user-store";
import { useWebPushStore } from "@/stores/web-push-store";

export function WebPushProvider({ children }: { children: React.ReactNode }) {
	const router = useRouter();
	const userId = useUserStore((state) => state.user?.id);
	const reconcile = useWebPushStore((state) => state.reconcile);

	useEffect(() => {
		if (!userId) return;
		void reconcile();
	}, [reconcile, userId]);

	useEffect(() => {
		if (!("serviceWorker" in navigator)) return;
		const container = navigator.serviceWorker;
		const handleMessage = (event: MessageEvent) => {
			const data = event.data as { type?: unknown; url?: unknown } | null;
			if (data?.type !== "notification-open" || typeof data.url !== "string") return;
			const url = new URL(data.url, window.location.origin);
			if (url.origin !== window.location.origin) return;
			event.ports[0]?.postMessage(true);
			router.push(`${url.pathname}${url.search}`);
		};
		container.addEventListener("message", handleMessage);
		container.startMessages();
		return () => {
			container.removeEventListener("message", handleMessage);
		};
	}, [router]);

	return children;
}
