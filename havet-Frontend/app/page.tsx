import PhoneOtpFlow from "@/components/PhoneOtpFlow";

const steps = [
	{ n: "142", t: "matched to your role" },
	{ n: "58", t: "meet your must-haves" },
	{ n: "31", t: "finished the real task" },
	{ n: "3", t: "ranked shortlist in 7 days" },
];

function Logo() {
  return (
    <a className="logo" href="/" aria-label="Havet AI home">
      <svg width="26" height="30" viewBox="0 0 26 30" aria-hidden="true">
        {/* tall bar with dot on top */}
        <circle cx="4" cy="3.6" r="3.2" fill="#0B4A38" />
        <rect x="1" y="10" width="6" height="19" rx="3" fill="#0B4A38" />
        {/* shorter bar + base dot */}
        <rect x="11" y="17" width="6" height="12" rx="3" fill="#1A9F76" />
        <circle cx="23" cy="26" r="3" fill="#1A9F76" />
      </svg>
      <span className="wordmark">havet <em>AI</em></span>
    </a>
  );
}

export default async function Home({
	searchParams,
}: {
	searchParams: Promise<{ token?: string | string[] }>;
}) {
	const search = await searchParams;
	const token = Array.isArray(search.token) ? search.token[0] : search.token;

	return (
		<div className="page">
			<div className="bg" aria-hidden="true" />

			<header className="site">
				<nav aria-label="Main">
					<Logo />
					<div className="links">
						<a href="#">Products</a><a href="#">Solutions</a><a href="#">Industries</a><a href="#">Resources</a>
					</div>
					
				</nav>
			</header>

			<main id="main">
				<span className="pill"><b />Verified workers..</span>
				<h1>Hire the workers <span> who can do the job.</span></h1>
				<p className="sub">	Tell us who you need. Havet helps you find, screen and verify suitable workers before you interview them.
      </p>

				<div className="stage">
					<PhoneOtpFlow sessionToken={token} />
				</div>

				<section className="pipe" aria-label="How Havet narrows a role">
					<h3>One role in, three proven people out</h3>
					<div className="steps">
						{steps.map((s) => (
							<div className="st" key={s.n}><b>{s.n}</b><span>{s.t}</span></div>
						))}
					</div>
					<p className="trust">Sample figures. Incubated at AIC-InFED, IIM Nagpur. Backed by AWS, Google Cloud, Microsoft and NVIDIA startup programs.</p>
				</section>
			</main>

			<footer>© 2026 Havet AI Pvt. Ltd. Verify your number through WhatsApp.</footer>
		</div>
	);
}