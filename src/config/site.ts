export const site = {
  name: 'Evan Cook',
  /** The browser-tab title for the home page. ⚠️ Mirrors <title> in index.html — that one is
   *  what search engines and a cold load see, this one is what the app restores when you
   *  navigate back to home. Change both together. */
  title: 'Evan Cook — tools and toys my friends and family use every day',
  /**
   * The one sentence a search result, a link preview and a screen reader's page summary all
   * show. ⚠️ Mirrors `<meta name="description">`, `og:description` and `twitter:description` in
   * index.html, and `description` in public/site.webmanifest — the app never renders it, so
   * nothing but src/site/landing.meta.test.ts would notice the four drifting apart.
   *
   * ⚠️ THE FIRST SENTENCE STANDS ON ITS OWN, at 143 characters. A search result shows about
   * 155 and cuts the rest mid-word, so the list of what is here ends before the cut and the
   * part that can be lost is the part a visitor finds out anyway.
   */
  description:
    'Tools and toys I build for my friends and family: a workout league, film ratings, a paint studio, a synth, minions you draw, and a lab of toys. Most of it works without an account.',
  url: 'https://evancook.dev/',
  domain: 'evancook.dev',
  /**
   * Who runs the family fund, in the words a member reads.
   *
   * ⚠️ A FIRST NAME, AND A SETTING RATHER THAN A LITERAL. The Investments card speaks to
   * children about money somebody else is putting in for them — "ask Evan to set one up",
   * "Evan catches that up" — and a surname there reads like a bank. It is here rather than
   * typed into the card so another family changes one line, which is the same reason
   * `_fund_timeline` takes the fund size from the data instead of hard-coding 33.
   */
  fundOwner: 'Evan',
  socials: {
    github: 'https://github.com/justanothertree',
    linkedin: 'https://www.linkedin.com/in/evan-cook-72686a2ab',
  },
}
