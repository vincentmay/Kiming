import "./legal.css";
import { Link } from "@tanstack/react-router";
import { Ban, ChevronRight, HardDrive, Landmark, ShieldCheck, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { OPERATOR, isPlaceholder } from "../lib/operator";
import { Back } from "./links";
import { CardSky } from "./sky";
import { TopCard } from "./ui";

/** The version of the privacy policy: change it with every change to what the page says. */
export const PRIVACY_VERSION = "22 December 2026";

/** One value of the operator's, marked plainly while it is still a placeholder. */
function Fill({ value }: { value: string }) {
  return isPlaceholder(value) ? <mark className="bx-legal-fill">{value}</mark> : <>{value}</>;
}

/** The operator's email, as a link once it is known. */
function Mail() {
  const email = OPERATOR.EMAIL;
  return isPlaceholder(email) ? <Fill value={email} /> : <a href={`mailto:${email}`}>{email}</a>;
}

/** The operator's name and postal address, as a letter has it. */
function Address() {
  return (
    <address className="bx-legal-address">
      <Fill value={OPERATOR.NAME} />
      <br />
      <Fill value={OPERATOR.STREET} />
      <br />
      <Fill value={OPERATOR.POSTCODE_CITY} />
      <br />
      <Fill value={OPERATOR.COUNTRY} />
    </address>
  );
}

/** A legal page: the way back, the sky card with its title, then its sections. */
function LegalPage({
  icon,
  title,
  line,
  children,
}: {
  icon: ReactNode;
  title: string;
  line: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="bx-page-set bx-set bx-legal">
      <Back />
      <TopCard className="bx-stage">
        <CardSky />
        <div className="bx-ent-in">
          <div className="bx-eh">
            <span className="bx-set-av" aria-hidden>
              {icon}
            </span>
            <div>
              <h1>{title}</h1>
              <p>{line}</p>
            </div>
          </div>
        </div>
      </TopCard>
      {children}
    </div>
  );
}

function Section({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id ? `${id}-h` : undefined}>
      <h2 className="bx-h2" id={id ? `${id}-h` : undefined}>
        {title}
      </h2>
      <div className="bx-panel bx-legal-text">{children}</div>
    </section>
  );
}

/** What is kept: its name, what it is and why, and for how long. */
function Item({ name, keep, children }: { name: string; keep: string; children: ReactNode }) {
  return (
    <div className="bx-legal-item">
      <dt>{name}</dt>
      <dd>
        {children}
        <span className="bx-legal-keep">{keep}</span>
      </dd>
    </div>
  );
}

const BASIS = {
  b: "Art. 6(1)(b) GDPR",
  f: "Art. 6(1)(f) GDPR",
  a: "Art. 6(1)(a) GDPR",
} as const;

export function Privacy() {
  return (
    <LegalPage
      icon={<ShieldCheck size={30} />}
      title="Privacy policy"
      line={`Version of ${PRIVACY_VERSION}. What Kiming keeps about you, where, why and for how long.`}
    >
      <ul className="bx-legal-short" aria-label="In short">
        <li>
          <Ban size={20} aria-hidden />
          <span>No analytics, no advertising, no tracking.</span>
        </li>
        <li>
          <UserRound size={20} aria-hidden />
          <span>An account is optional. Without one, your choices stay in your browser.</span>
        </li>
        <li>
          <HardDrive size={20} aria-hidden />
          <span>
            An account holds only what it needs to work, and you can delete it in the app.
          </span>
        </li>
      </ul>

      <Section title="Who is responsible" id="controller">
        <p>The controller under the GDPR is Kiming's operator, a private individual:</p>
        <Address />
        <p>
          Email: <Mail />. Write there for anything about your data. There is no data protection
          officer; the law does not require one for a project of this size. See also the{" "}
          <Link to="/imprint">imprint</Link>.
        </p>
      </Section>

      <Section title="When you open Kiming" id="visit">
        <dl className="bx-legal-items">
          <Item
            name="Hosting (Cloudflare)"
            keep="We keep no server logs. Cloudflare keeps its own for a short time, as its policy says."
          >
            Kiming is served by Cloudflare's network. Like any website, it receives your IP address,
            the address of the page, the time, and what your browser says about itself, in order to
            deliver the page and protect it from attacks. If a page fails to load, your browser may
            send Cloudflare a short network error report. Basis: {BASIS.f}; our legitimate interest
            is a site that works and is secure.
          </Item>
          <Item name="Live data (Convex)" keep="Not stored by us.">
            Schedules and results arrive over a live connection to Convex, which sees your IP
            address while the connection is open. Basis: {BASIS.f}, to show the data you asked for.
          </Item>
          <Item name="Error reports" keep="Deleted 30 days after an error was last seen.">
            When something breaks in the app, it reports the error message, where in the code it
            happened, the app's version, the page's path and the browser family with its major
            version (for example "Safari 18 iOS"). Email addresses, long numbers and the query part
            of web addresses are removed from the message first. No account, IP address or device ID
            is stored with a report. Basis: {BASIS.f}, to find and fix faults.
          </Item>
          <Item
            name="Pictures and data from other sites"
            keep="Their own logs and policies apply; we receive nothing from them about you."
          >
            Team logos, player photos, flags and the characters of a game are loaded straight from
            their hosts: PandaScore, Lichess, Wikimedia Commons, Riot Games, Valve (Dota 2 heroes,
            from steamstatic.com), flagcdn.com and Nadeo (Trackmania). Chess pages ask lichess.org
            for live moves, engine evaluations and FIDE player data; League player pages ask
            lol.fandom.com for champion statistics. Each of these receives your IP address and
            browser details, as with any request on the web. Basis: {BASIS.f}, to show pictures and
            live data without copying them.
          </Item>
          <Item
            name="Streams"
            keep="Only while the player is open; the platform's own policy applies."
          >
            A stream player (Twitch, YouTube in its privacy-enhanced mode, or Kick) is loaded only
            when you start it yourself. From then on that platform receives your IP address and may
            store cookies or similar data on your device. Basis: your consent by starting the player
            ({BASIS.a}, § 25(1) TDDDG); close the player to end it.
          </Item>
        </dl>
        <p>
          Fonts and icons are part of Kiming itself; no font service is contacted. Kiming uses no
          analytics, advertising or tracking tools, builds no profiles and makes no automated
          decisions about you.
        </p>
      </Section>

      <Section title="What stays in your browser" id="browser">
        <p>
          Kiming keeps the following on your device, only to work as you use it. It is strictly
          necessary for the service you ask for (§ 25(2) no. 2 TDDDG). You can delete all of it in
          your browser's settings for the site.
        </p>
        <ul className="bx-legal-list">
          <li>Your settings: appearance, clock, time zone, hidden scores, the chess board.</li>
          <li>What you follow and the scores you revealed, while you are not signed in.</li>
          <li>
            The matches whose teams you asked to see although they are hidden, and the language you
            last watched a recording in.
          </li>
          <li>Pages you opened recently (for search), and whether you have seen the welcome.</li>
          <li>
            The game you picked on Live, the ranking you last looked at, and how many error reports
            were sent today.
          </li>
          <li>
            The steps of the back button, the rounds you opened and what you chose in Multi-view,
            until the tab is closed.
          </li>
          <li>
            A copy of the last public match data, so that the next visit shows something at once. It
            is replaced on every visit and ignored after 12 hours.
          </li>
          <li>
            Clerk's sign-in cookies (such as <code>__session</code> and <code>__client_uat</code>),
            which tell Kiming whether you are signed in. They are set on every visit, signed in or
            not, and last until you sign out or they expire.
          </li>
          <li>A service worker that shows alerts, once you switch alerts on for the device.</li>
        </ul>
      </Section>

      <Section title="Your account" id="account">
        <p>
          You do not need an account. With one, what you follow is the same on every device. Signing
          in is run by Clerk, either with your email address and a one-time code, or with another
          service such as Google (Discord and Twitch where offered). If you use another service, it
          learns that you sign in to Kiming, and its own privacy policy applies.
        </p>
        <dl className="bx-legal-items">
          <Item name="At Clerk" keep="Until the account is deleted.">
            Your email address; with another service, also the name, profile picture and account ID
            it shares; and your sessions, with IP address, browser and device, which you can see
            under Manage account. Settings shows your name, email and picture. Clerk sends the
            emails with sign-in codes and may run a bot check when an account is created.
          </Item>
          <Item
            name="At Convex"
            keep="Until you remove it, or the account is deleted, which deletes it at once. The record of sent alerts: 3 days."
          >
            Stored under an ID from Clerk, not your email: what you follow, with its alert switches;
            the matches whose hidden score you revealed; the secret part of your calendar link; your
            default alert switches; the devices you switched alerts on for; and a record of the
            alerts sent, so that none is sent twice.
          </Item>
        </dl>
        <p>Basis: {BASIS.b}, to provide the account you asked for.</p>
        <p>
          <b>Calendar.</b> Your calendar link holds a random secret. Whoever has it sees the matches
          of what you follow, including your calendar app's provider, which fetches it regularly.
          Make a new link in Settings at any time; the old one stops working.
        </p>
        <p>
          <b>Alerts.</b> Only when you switch them on for a device, which your browser asks you to
          allow. Kiming then stores the push address your browser gives it and the keys to encrypt
          messages for it. Alerts go through the push service of your browser's maker (Apple,
          Google, Mozilla or Microsoft), which sees the push address, the time and the size of each
          message, but not its content. Basis: your consent ({BASIS.a}, § 25(1) TDDDG). Withdraw it
          by switching alerts off in Settings or blocking them in your browser; the device is then
          removed. It is also removed when the push service reports the address as gone.
        </p>
      </Section>

      <Section title="Who processes data for us" id="processors">
        <dl className="bx-legal-items">
          <Item
            name="Cloudflare, Inc. (USA, global network)"
            keep="Transfer: certified under the EU–US Data Privacy Framework."
          >
            Hosting and delivery of the site.
          </Item>
          <Item
            name="Convex, Inc. (USA)"
            keep="Transfer: standard contractual clauses or the EU–US Data Privacy Framework, as the provider offers."
          >
            Database and server functions: live data, accounts' lists, alerts, error reports.
          </Item>
          <Item
            name="Clerk, Inc. (USA)"
            keep="Transfer: certified under the EU–US Data Privacy Framework."
          >
            Accounts, sign-in and the emails with sign-in codes.
          </Item>
        </dl>
        <p>
          They work for us under data processing terms (Art. 28 GDPR). The sign-in services (Google,
          Discord, Twitch), the push services (Apple, Google, Mozilla, Microsoft), the picture and
          data hosts and the stream platforms named above act on their own responsibility. Some of
          them are in the USA or elsewhere outside the EU. For the USA, the European Commission has
          found that companies certified under the EU–US Data Privacy Framework protect data
          adequately (Art. 45 GDPR); otherwise transfers rest on standard contractual clauses (Art.
          46 GDPR), as each provider offers.
        </p>
      </Section>

      <Section title="Your rights" id="rights">
        <p>
          You have the right to access your data (Art. 15 GDPR), to have it corrected (Art. 16) or
          deleted (Art. 17), to restrict its processing (Art. 18), to receive it in a portable form
          (Art. 20), and to object to processing based on legitimate interests (Art. 21). You can
          withdraw a consent at any time, for the future (Art. 7(3)). You may also complain to a
          data protection supervisory authority, in particular the one where you live or work (Art.
          77).
        </p>
        <p>
          <b>Deleting your account.</b> In Settings, under Delete account. Everything Kiming holds
          for the account at Convex is deleted at once, then the account at Clerk, which removes its
          own copy under{" "}
          <a href="https://clerk.com/legal/privacy" rel="noreferrer" target="_blank">
            its privacy policy
          </a>
          . If you cannot sign in any more, email <Mail /> from the address of your account and we
          delete it for you, within one month at the latest.
        </p>
        <p>
          You do not have to give us any data: everything but alerts, the calendar link and having
          your choices on every device works without an account. An account needs an email address
          or another sign-in service.
        </p>
      </Section>

      <Section title="Changes" id="changes">
        <p>
          When Kiming changes what it keeps, this page changes with it. The date at the top says
          which version you are reading.
        </p>
      </Section>
    </LegalPage>
  );
}

export function Imprint() {
  return (
    <LegalPage
      icon={<Landmark size={30} />}
      title="Imprint"
      line="Impressum. Who runs Kiming, and how to reach them."
    >
      <Section title="Operator" id="operator">
        <p>Information under § 5 DDG:</p>
        <Address />
        <p>
          Email: <Mail />
        </p>
      </Section>
      <Section title="About Kiming" id="about">
        <p>
          Kiming is a private, non-commercial project. Its match data comes from the sources named
          at the foot of each match and event; it can be late or wrong. Links to other sites lead to
          content their operators are responsible for.
        </p>
      </Section>
      <nav className="bx-panel bx-legal-links" aria-label="Legal">
        <Link to="/privacy">
          <ShieldCheck size={18} aria-hidden />
          <span>Privacy policy</span>
          <ChevronRight size={18} aria-hidden />
        </Link>
      </nav>
    </LegalPage>
  );
}

/** The two legal pages, as a panel of links: at the foot of Settings. */
export function LegalLinks() {
  return (
    <nav className="bx-panel bx-legal-links" aria-label="Legal">
      <Link to="/privacy">
        <ShieldCheck size={18} aria-hidden />
        <span>Privacy policy</span>
        <ChevronRight size={18} aria-hidden />
      </Link>
      <Link to="/imprint">
        <Landmark size={18} aria-hidden />
        <span>Imprint</span>
        <ChevronRight size={18} aria-hidden />
      </Link>
    </nav>
  );
}
