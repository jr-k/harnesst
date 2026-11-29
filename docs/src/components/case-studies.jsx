import Link from "next/link";
import { getPageMap } from "nextra/page-map";

/**
 * Case studies — a Medium-like section: cards on the index, a wide article
 * column with a byline header inside. Server components: the card list reads
 * each article's frontmatter from the page map, so adding a case study is one
 * MDX file with frontmatter plus a `_meta.js` entry.
 */

const formatDate = (value) =>
	value
		? new Date(value).toLocaleDateString("en-US", {
				month: "short",
				day: "numeric",
				year: "numeric",
				// Date-only frontmatter parses as UTC midnight; format it in UTC
				// too, or a server west of UTC shows the day before.
				timeZone: "UTC",
			})
		: null;

const initials = (name = "") =>
	name
		.split(/\s+/)
		.filter(Boolean)
		.slice(0, 2)
		.map((part) => part[0].toUpperCase())
		.join("");

function Byline({ author, authorRole, date, readingTime, size = "sm" }) {
	const meta = [formatDate(date), readingTime].filter(Boolean).join(" · ");
	return (
		<div className={`hn-cs-byline hn-cs-byline-${size}`}>
			<span className="hn-cs-avatar" aria-hidden="true">
				{initials(author) || "·"}
			</span>
			<span className="hn-cs-byline-text">
				<span className="hn-cs-author">
					{author}
					{authorRole && <span className="hn-cs-author-role"> · {authorRole}</span>}
				</span>
				{meta && <span className="hn-cs-meta">{meta}</span>}
			</span>
		</div>
	);
}

function Tags({ tags }) {
	if (!tags?.length) return null;
	return (
		<div className="hn-cs-tags">
			{tags.map((tag) => (
				<span key={tag} className="hn-cs-tag">
					{tag}
				</span>
			))}
		</div>
	);
}

export function CaseStudiesHero() {
	return (
		<header className="hn-cs-hero">
			<h1 className="hn-cs-hero-title">Built on Harnesst</h1>
			<p className="hn-cs-hero-sub">
				Real builds, written up end to end: what the agent looked like, which
				tools and skills it used, and what it took to make it useful.
			</p>
		</header>
	);
}

// Local covers live in public/; a plain <img> does not get the base path
// the site is served under (GitHub Pages: /harnesst).
const assetUrl = (src) =>
	src?.startsWith("/") ? `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}${src}` : src;

/** One card per article under /case-studies, newest first. */
export async function CaseStudyCards() {
	const items = await getPageMap("/case-studies");
	const articles = items
		.filter((item) => item.frontMatter && item.route && item.name !== "index")
		.sort((a, b) => String(b.frontMatter.date ?? "").localeCompare(String(a.frontMatter.date ?? "")));

	if (articles.length === 0) {
		return <p className="hn-cs-empty">No case study yet — be the first to write one below.</p>;
	}

	return (
		<div className="hn-cs-grid">
			{articles.map(({ route, frontMatter: fm }) => (
				<Link key={route} href={route} className="hn-cs-card">
					<div className="hn-cs-cover">
						{fm.image && <img src={assetUrl(fm.image)} alt={fm.imageAlt ?? ""} loading="lazy" />}
					</div>
					<div className="hn-cs-card-body">
						<Tags tags={fm.tags} />
						<h2 className="hn-cs-card-title">{fm.title}</h2>
						{fm.description && <p className="hn-cs-card-desc">{fm.description}</p>}
						<Byline
							author={fm.author}
							authorRole={fm.authorRole}
							date={fm.date}
							readingTime={fm.readingTime}
						/>
					</div>
				</Link>
			))}
		</div>
	);
}

/** Article masthead — spread the page's `metadata` (its frontmatter) into it. */
export function ArticleHeader({
	title,
	description,
	author,
	authorRole,
	date,
	readingTime,
	tags,
	image,
	imageAlt,
}) {
	return (
		<header className="hn-article-header">
			<Link href="/case-studies" className="hn-cs-back">
				← Case studies
			</Link>
			<Tags tags={tags} />
			<h1 className="hn-article-title">{title}</h1>
			{description && <p className="hn-article-sub">{description}</p>}
			<Byline author={author} authorRole={authorRole} date={date} readingTime={readingTime} size="lg" />
			{image && (
				<figure className="hn-article-cover">
					<img src={assetUrl(image)} alt={imageAlt ?? ""} />
					{imageAlt && <figcaption>{imageAlt}</figcaption>}
				</figure>
			)}
		</header>
	);
}
