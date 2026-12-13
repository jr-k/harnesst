import Link from "next/link";
import { useTranslations } from "next-intl";
import { Lock } from "lucide-react";
import { Fragment } from "react";
import { cn } from "@/lib/utils";
import {
	ActionButton,
	type ActionButtonProps,
} from "@/components/ui/action-button";

export interface BreadcrumbSegment {
	label: string;
	href?: string;
}

/**
 * 52px top bar for workspace subpages (MCP servers add/custom/detail,
 * trigger editor/detail): mono breadcrumb trail on the left, an optional
 * status badge (e.g. UNSAVED), action buttons on the right. Mirrors the
 * agent editor's header bar.
 */
export function SubpageHeader({
	trail,
	badge,
	children,
}: {
	trail: BreadcrumbSegment[];
	badge?: React.ReactNode;
	children?: React.ReactNode;
}) {
	return (
		<header className="flex h-[52px] shrink-0 items-center gap-3 border-b border-border pl-14 pr-4 md:px-7">
			<nav className="flex min-w-0 items-center overflow-hidden whitespace-nowrap text-[13px] text-label dark:text-panel-dim">
				{trail.map((segment, i) => {
					const isLast = i === trail.length - 1;
					const href = segment.href ?? (i === 0 ? "/" : undefined);
					const segmentClass = cn(
						"block truncate",
						i === 0 || isLast ? "shrink-0" : "min-w-0",
						isLast && "font-medium text-foreground",
					);
					return (
						<Fragment key={`${segment.label}-${i}`}>
							{i > 0 && (
								<span className="mx-1.5 shrink-0 text-ghost dark:text-panel-dim">
									/
								</span>
							)}
							{href ? (
								<Link
									href={href}
									className={cn(
										segmentClass,
										"rounded-[3px] transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/35",
									)}
								>
									{segment.label}
								</Link>
							) : (
								<span className={segmentClass}>
									{segment.label}
								</span>
							)}
						</Fragment>
					);
				})}
			</nav>
			{badge}
			<div className="ml-auto flex shrink-0 items-center gap-2">{children}</div>
		</header>
	);
}

/** Amber UNSAVED chip for explicit-save editors (matches the agent editor). */
export function UnsavedBadge() {
	const t = useTranslations("layout.subpage");
	return (
		<span className="whitespace-nowrap rounded-md bg-warning-bg px-2 py-0.5 text-[11.5px] font-medium text-warning">
			{t("unsaved")}
		</span>
	);
}

/**
 * Inert "Read-only" marker, sized like a header button so it sits in the
 * slot the Edit button would occupy. Muted and cursor-default: it holds the
 * place of an action rather than offering one.
 */
export function HeaderReadOnly({ title }: { title?: string }) {
	const t = useTranslations("layout.subpage");
	return (
		<span
			title={title}
			className="flex h-8 shrink-0 cursor-default items-center gap-1.5 whitespace-nowrap rounded-md border border-input bg-card px-3 text-[13px] font-medium text-meta dark:bg-white/[0.03] dark:text-panel-dim"
		>
			<Lock className="size-3.5" />
			{t("readOnly")}
		</span>
	);
}

/** Outline header button (Cancel, Edit server…). Teal text via `accent`. */
export function HeaderButton({
	accent = false,
	className,
	children,
	...props
}: ActionButtonProps & { accent?: boolean }) {
	return (
		<ActionButton
			className={cn(
				"flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-input bg-card px-3 text-[13px] font-medium shadow-raised transition-colors hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/10 dark:bg-white/[0.03] dark:hover:bg-white/[0.06]",
				accent
					? "text-foreground dark:text-foreground"
					: "text-foreground",
				className,
			)}
			{...props}
		>
			{children}
		</ActionButton>
	);
}

/** Filled brand primary header button (Save changes, Add server…). */
export function HeaderPrimaryButton({
	className,
	children,
	...props
}: ActionButtonProps) {
	return (
		<ActionButton
			className={cn(
				"inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-foreground px-3.5 text-[13px] font-medium text-background transition-colors hover:bg-foreground/90 disabled:cursor-not-allowed disabled:opacity-50",
				className,
			)}
			{...props}
		>
			{children}
		</ActionButton>
	);
}
