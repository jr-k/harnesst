"use client";

import { Suspense, useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { useSearchParams } from "next/navigation";

import { AuthShell } from "@/components/auth/auth-shell";

const AUTO_CLOSE_SECONDS = 5;

function closeWindow(onBlocked: () => void) {
	window.close();
	// Browsers ignore close() on a tab the user opened themselves.
	window.setTimeout(() => {
		if (!window.closed) onBlocked();
	}, 300);
}

function SuccessCard({ serverName }: { serverName: string | null }) {
	const [remaining, setRemaining] = useState(AUTO_CLOSE_SECONDS);
	const [closeBlocked, setCloseBlocked] = useState(false);

	useEffect(() => {
		if (remaining <= 0) {
			closeWindow(() => {
				setCloseBlocked(true);
			});
			return;
		}
		const timer = window.setTimeout(() => {
			setRemaining((value) => value - 1);
		}, 1000);
		return () => {
			window.clearTimeout(timer);
		};
	}, [remaining]);

	return (
		<div className="rounded-[12px] border border-border bg-card p-4 shadow-sm">
			<div className="flex items-start gap-3">
				<span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-success-bg text-success">
					<Check className="size-4.5" strokeWidth={2.5} />
				</span>
				<div className="min-w-0 flex-1">
					<p className="truncate font-display text-[16px] font-semibold text-foreground">
						{serverName ?? "MCP server"}
					</p>
					<p className="mt-0.5 text-[13px] leading-5 text-body">
						Your account is connected. Its tools are ready for your agents.
					</p>
				</div>
			</div>

			<div className="mt-4 border-t border-border pt-4">
				{closeBlocked ? (
					<p className="text-[13px] leading-5 text-body">
						You can close this tab and return to Harnesst.
					</p>
				) : (
					<>
						<div className="flex items-center justify-between gap-3">
							<p className="text-[13px] leading-5 text-body" aria-live="polite">
								{remaining > 0
									? `This window closes in ${remaining} second${remaining === 1 ? "" : "s"}.`
									: "Closing this window…"}
							</p>
							<button
								type="button"
								onClick={() => {
									closeWindow(() => {
										setCloseBlocked(true);
									});
								}}
								className="flex h-8 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-md bg-foreground px-3 text-[12.5px] font-semibold text-background transition-colors hover:bg-foreground/90"
							>
								Close now
							</button>
						</div>
						<div className="mt-3 h-1 overflow-hidden rounded-full bg-hover">
							<div
								className="h-full rounded-full bg-brand transition-[width] duration-1000 ease-linear"
								style={{
									width: `${(remaining / AUTO_CLOSE_SECONDS) * 100}%`,
								}}
							/>
						</div>
					</>
				)}
			</div>
		</div>
	);
}

function ErrorCard({ message }: { message: string }) {
	const [closeBlocked, setCloseBlocked] = useState(false);

	return (
		<>
			<div
				role="alert"
				className="flex items-start gap-3 rounded-[10px] border border-destructive/20 bg-destructive/5 px-4 py-3 text-[13px] leading-5 text-destructive"
			>
				<X className="mt-0.5 size-4 shrink-0" />
				<span>{message}</span>
			</div>
			{closeBlocked ? (
				<p className="text-[13px] leading-5 text-body">
					You can close this tab and return to Harnesst.
				</p>
			) : (
				<button
					type="button"
					onClick={() => {
						closeWindow(() => {
							setCloseBlocked(true);
						});
					}}
					className="flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-md bg-foreground px-4 text-[13.5px] font-semibold text-background transition-colors hover:bg-foreground/90"
				>
					Close window
				</button>
			)}
		</>
	);
}

function ConnectedContent() {
	const searchParams = useSearchParams();
	const error = searchParams.get("error");
	const serverName = searchParams.get("server");

	if (error) {
		return (
			<AuthShell
				title="Connection failed"
				description="The MCP server could not be connected to your account."
				footer="You can start the connection again from Harnesst."
			>
				<ErrorCard message={error} />
			</AuthShell>
		);
	}

	return (
		<AuthShell
			title="You're all set"
			description="Authorization succeeded. You can close this window and go back to Harnesst."
		>
			<SuccessCard serverName={serverName} />
		</AuthShell>
	);
}

export default function MCPConnectedPage() {
	return (
		<Suspense>
			<ConnectedContent />
		</Suspense>
	);
}
