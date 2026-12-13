import { useTranslations } from "next-intl";
import { isDesktop } from "@/lib/desktop";

export default function AuthLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	const t = useTranslations("auth");
	return (
		<div className="fixed inset-0 overflow-auto bg-marketing dark:bg-background">
			{isDesktop ? (
				// The desktop shell opens the session and navigates away; there
				// is no account to sign in to.
				<div className="flex h-full items-center justify-center text-[13px] text-subtle">
					{t("openingWorkspace")}
				</div>
			) : (
				children
			)}
		</div>
	);
}
