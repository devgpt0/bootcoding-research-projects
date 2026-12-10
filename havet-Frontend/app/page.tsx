import HomeEntry from "@/components/HomeEntry";
import PhoneOtpFlow from "@/components/PhoneOtpFlow";
import SiteNav from "@/components/SiteNav";

const steps = [
	{ n: "142", t: "matched to your role" },
	{ n: "58", t: "meet your must-haves" },
	{ n: "31", t: "finished the real task" },
	{ n: "3", t: "ranked shortlist in 7 days" },
];

export default async function Home({
	searchParams,
}: {
	searchParams: Promise<{ token?: string | string[] }>;
}) {
	const search = await searchParams;
	const tokenParam = Array.isArray(search.token) ? search.token[0] : search.token;
	const sessionToken = search.token === undefined ? null : tokenParam ?? "";

	return (
		<HomeEntry sessionTokenFromUrl={sessionToken}>
		<div className="page">
			<div className="bg" aria-hidden="true" />

			<SiteNav />

			<main id="main">
				<span className="pill"><b />Verified workers..</span>
				<h1>Hire the workers <span> who can do the job.</span></h1>
				<p className="sub">
					Tell us who you need. Havet helps you find, screen and verify suitable workers before you interview them.
				</p>

				<div className="stage">
					<PhoneOtpFlow />
				</div>

				<section className="pipe" aria-label="How Havet narrows a role">
					<h3>One role in, three proven people out</h3>
					<div className="steps">
						{steps.map((s) => (
							<div className="st" key={s.n}>
								<b>{s.n}</b>
								<span>{s.t}</span>
							</div>
						))}
					</div>
					<p className="trust">
						Sample figures. Incubated at AIC-InFED, IIM Nagpur. Backed by AWS, Google Cloud, Microsoft and NVIDIA startup programs.
					</p>
				</section>
			</main>

			<footer>© 2026 Havet AI Pvt. Ltd. Verify your number through WhatsApp.</footer>
		</div>
		</HomeEntry>
	);
}
