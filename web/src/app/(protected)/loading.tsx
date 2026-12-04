import { ContentLoader } from "@/components/ui/content-loader";

/**
 * Lets navigation commit at once, inside the app chrome, instead of waiting
 * for the server render. A boundary only covers a change of its direct child
 * segment, so each section with subpages re-exports it.
 */
export default function ProtectedLoading() {
	return <ContentLoader className="h-full" />;
}
