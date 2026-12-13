import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PublicConversationView } from "./public-conversation-view";

export async function generateMetadata(): Promise<Metadata> {
	const t = await getTranslations("share");
	return {
		title: t("metaTitle"),
		referrer: "no-referrer",
		robots: {
			index: false,
			follow: false,
			nocache: true,
		},
	};
}

export default async function SharedConversationPage({
	params,
}: {
	params: Promise<{ shareId: string }>;
}) {
	const { shareId } = await params;
	return <PublicConversationView shareId={shareId} />;
}
