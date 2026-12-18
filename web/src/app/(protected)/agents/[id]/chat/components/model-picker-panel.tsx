"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
	CheckIcon,
	ChevronsUpDownIcon,
	SearchIcon,
	SlidersHorizontalIcon,
} from "lucide-react";

import { ModelSelectorLogo } from "@/components/ai-elements/model-selector";
import { DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, type DropdownItem } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { Model } from "@/types/models";

type Provider = { name: string; slug: string; models: Model[] };

function groupByProvider(models: Model[]): Provider[] {
	const providers = new Map<string, Provider>();
	for (const model of models) {
		const provider = providers.get(model.chef);
		if (provider) provider.models.push(model);
		else
			providers.set(model.chef, {
				name: model.chef,
				slug: model.chefSlug,
				models: [model],
			});
	}
	return [...providers.values()];
}

/** Providers on a rail, the chosen one's models beside it; a search looks
 *  through every provider. */
export function ModelPickerPanel({
	models,
	currentModel,
	disabled,
	onSelect,
	emptyState,
	settingsHref,
	onNavigate,
	effort,
}: {
	models: Model[];
	currentModel: string | undefined;
	disabled: boolean;
	onSelect: (modelId: string) => void;
	/** Replaces the picker when no model can be chosen. */
	emptyState?: ReactNode;
	/** Shown to admins only. */
	settingsHref?: string;
	onNavigate: () => void;
	effort: { label: string; items: DropdownItem[]; disabled: boolean } | null;
}) {
	const t = useTranslations("chat.composer.model");
	const tComposer = useTranslations("chat.composer");
	const providers = useMemo(() => groupByProvider(models), [models]);
	const [activeName, setActiveName] = useState(
		() => models.find((model) => model.id === currentModel)?.chef ?? null,
	);
	const [query, setQuery] = useState("");
	const active =
		providers.find((provider) => provider.name === activeName) ??
		providers.at(0);
	const needle = query.trim().toLowerCase();
	const shown = needle
		? models.filter(
				(model) =>
					model.name.toLowerCase().includes(needle) ||
					model.chef.toLowerCase().includes(needle),
			)
		: (active?.models ?? []);

	return (
		<>
			<DialogTitle className="sr-only">{t("dialogTitle")}</DialogTitle>
			<DialogDescription className="sr-only">
				{t("dialogDescription")}
			</DialogDescription>
			<div className="flex h-[min(70dvh,480px)] min-h-0">
				{!emptyState && (
					<nav
						aria-label={t("providers")}
						className="flex w-[60px] shrink-0 flex-col items-center gap-1.5 border-r border-hairline py-3 dark:border-white/10"
					>
						<div className="flex min-h-0 flex-1 flex-col items-center gap-1.5 overflow-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
							{providers.map((provider) => {
								const selected = !needle && provider.name === active?.name;
								return (
									<button
										key={provider.name}
										type="button"
										title={provider.name}
										aria-label={provider.name}
										aria-pressed={selected}
										onClick={() => {
											setActiveName(provider.name);
											setQuery("");
										}}
										className={cn(
											"flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-[10px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-brand/35",
											selected
												? "bg-hover dark:bg-white/10"
												: "hover:bg-hover dark:hover:bg-white/5",
										)}
									>
										<ModelSelectorLogo provider={provider.slug} className="size-5" />
									</button>
								);
							})}
						</div>
						{settingsHref && (
							<Link
								href={settingsHref}
								title={t("configure")}
								aria-label={t("configure")}
								onClick={onNavigate}
								className="flex size-10 shrink-0 items-center justify-center rounded-[10px] text-meta outline-none transition-colors hover:bg-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/35 dark:text-panel-dim dark:hover:bg-white/5 dark:hover:text-panel-button"
							>
								<SlidersHorizontalIcon className="size-[18px]" />
							</Link>
						)}
					</nav>
				)}

				<div className="flex min-w-0 flex-1 flex-col">
					{emptyState ?? (
						<>
							<div className="px-5 pt-5 pr-12">
								<h2 className="truncate text-[17px] font-semibold text-foreground">
									{needle ? t("results") : active?.name}
								</h2>
								<p className="mt-0.5 text-[13px] text-meta dark:text-panel-dim">
									{t("modelCount", {
										count: needle ? shown.length : (active?.models.length ?? 0),
									})}
								</p>
							</div>

							<label className="mx-4 mt-3 flex h-10 shrink-0 cursor-text items-center gap-2.5 rounded-[10px] bg-hover px-3 text-meta dark:bg-white/[0.06] dark:text-panel-dim">
								<SearchIcon className="size-4 shrink-0" />
								<input
									value={query}
									onChange={(event) => {
										setQuery(event.target.value);
									}}
									placeholder={t("search")}
									aria-label={t("search")}
									className="min-w-0 flex-1 bg-transparent text-[14px] text-foreground outline-none placeholder:text-meta dark:placeholder:text-panel-dim"
								/>
							</label>

							<div
								role="listbox"
								aria-label={needle ? t("results") : active?.name}
								className="min-h-0 flex-1 overflow-auto px-2 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
							>
								{shown.length === 0 ? (
									<div className="px-4 py-8 text-center text-[13px] text-meta dark:text-panel-dim">
										{t("empty")}
									</div>
								) : (
									shown.map((model) => {
										const isActive = model.id === currentModel;
										return (
											<button
												key={model.id}
												type="button"
												role="option"
												data-keyboard-option="true"
												aria-selected={isActive}
												disabled={disabled}
												onClick={() => {
													onSelect(model.id);
												}}
												className="flex w-full cursor-pointer items-center gap-3 rounded-[10px] px-3 py-2.5 text-left text-[14px] font-medium text-foreground outline-none transition-colors hover:bg-hover focus-visible:bg-hover focus-visible:ring-2 focus-visible:ring-brand/35 disabled:cursor-not-allowed disabled:opacity-60 dark:hover:bg-white/5 dark:focus-visible:bg-white/5"
											>
												<span
													aria-hidden
													className={cn(
														"flex size-[18px] shrink-0 items-center justify-center rounded-full",
														isActive
															? "bg-foreground text-background"
															: "border-[1.5px] border-meta/60 dark:border-panel-dim/60",
													)}
												>
													{isActive && <CheckIcon className="size-3" strokeWidth={3.5} />}
												</span>
												<span className="truncate">{model.name}</span>
												{model.isDefault && (
													<span className="shrink-0 whitespace-nowrap rounded-md bg-hover px-1.5 py-0.5 text-[11.5px] font-medium text-meta dark:bg-white/10 dark:text-panel-dim">
														{t("default")}
													</span>
												)}
												{needle && (
													<span className="ml-auto flex shrink-0 items-center gap-1.5 text-[12px] text-meta dark:text-panel-dim">
														<ModelSelectorLogo provider={model.chefSlug} className="size-3.5" />
														{model.chef}
													</span>
												)}
											</button>
										);
									})
								)}
							</div>

							{effort && (
								<div className="flex shrink-0 items-center justify-between gap-3 border-t border-hairline px-5 py-3 dark:border-white/10">
									<span className="text-[13.5px] text-meta dark:text-panel-dim">
										{tComposer("effort.label")}
									</span>
									<DropdownMenu
										align="end"
										side="top"
										items={effort.items}
										trigger={
											<button
												type="button"
												disabled={effort.disabled}
												className="flex h-9 min-w-36 cursor-pointer items-center justify-between gap-3 whitespace-nowrap rounded-[10px] bg-hover px-3 text-[13.5px] font-medium text-foreground outline-none transition-colors hover:bg-hover/80 focus-visible:ring-2 focus-visible:ring-brand/35 disabled:cursor-not-allowed disabled:opacity-60 data-[state=open]:bg-hover dark:bg-white/[0.06] dark:hover:bg-white/10"
											>
												{effort.label}
												<ChevronsUpDownIcon className="size-4 shrink-0 text-meta dark:text-panel-dim" />
											</button>
										}
									/>
								</div>
							)}
						</>
					)}
				</div>
			</div>
		</>
	);
}
