/**
 * "After dark": an opt-in mode with bolder prompts — flirty, confessions, relationships
 * and awkward truths. Suggestive at most: never sexually explicit, nothing about minors,
 * no violence, drugs or hate. It is off by default; turning it on needs the birth date
 * again (checked on the device, never stored) and the rules in firebase/nk.rules decide
 * who can read after-dark polls and links.
 *
 * Prompts are written in English; on the web, lang/<code>.json carries each one in the
 * other 12 languages and `localized()` picks the one on screen.
 */
import type { QuestionType } from './types';

export type AfterDarkTheme = 'flirty' | 'confessions' | 'relationships' | 'awkward';
export type AfterDarkPrompt = { id: string; theme: AfterDarkTheme; kind: 'poll' | 'ask'; text: string; type: QuestionType };

export const AFTER_DARK_THEMES: { key: AfterDarkTheme; label: string; icon: 'heart-outline' | 'lock-closed-outline' | 'people-outline' | 'happy-outline' }[] = [
  { key: 'flirty', label: 'Flirty', icon: 'heart-outline' },
  { key: 'confessions', label: 'Confessions', icon: 'lock-closed-outline' },
  { key: 'relationships', label: 'Relationships', icon: 'people-outline' },
  { key: 'awkward', label: 'Awkward truths', icon: 'happy-outline' },
];

/** Poll prompts: "yn" = Yes / No, "ad" = Agree / Disagree, "fq" = Never / Sometimes / Often. */
type Raw = [string, ('yn' | 'ad' | 'fq')?];
const TYPE = { yn: 'yes_no', ad: 'agree_disagree', fq: 'frequency' } as const;

const POLLS: Record<AfterDarkTheme, Raw[]> = {
  flirty: [
    ['Have you ever flirted with someone just to see if you still had it?'],
    ['Have you ever had a crush on a friend’s sibling?'],
    ['Have you ever sent a risky text and then turned your phone face down?'],
    ['Would you make the first move if you were sure they liked you?'],
    ['Have you ever pretended to be busy so you didn’t seem too keen?'],
    ['Have you ever got a crush on someone just from their voice?'],
    ['Have you ever practised a flirty line in the mirror?'],
    ['Do you flirt without realising you’re doing it?', 'fq'],
    ['Have you ever liked an old photo by accident while looking someone up?'],
    ['Would you date someone all your friends have a crush on too?'],
    ['Have you ever dressed up for someone who never noticed?'],
    ['Confidence is more attractive than looks.', 'ad'],
    ['Have you ever fallen for someone at a wedding?'],
    ['Have you ever kept a conversation going just to hear them laugh?'],
    ['Do you reread flirty messages before you fall asleep?', 'fq'],
    ['Have you ever had a crush on a coworker?'],
    ['Would you message someone you like first?'],
    ['Have you ever rehearsed asking someone out and then backed out?'],
    ['A good-morning text is more romantic than flowers.', 'ad'],
    ['Have you ever winked at a stranger?'],
    ['Have you ever had chemistry with someone you’d never date?'],
    ['Have you ever caught feelings for someone in a group chat you’ve never met?'],
    ['Have you ever had a holiday romance you still think about?'],
    ['Do you get butterflies when your crush is typing?', 'fq'],
  ],
  confessions: [
    ['Have you ever read someone’s messages over their shoulder?'],
    ['Have you ever looked up an ex’s new partner online?'],
    ['Have you ever faked liking a gift from someone you were dating?'],
    ['Have you ever said “I love you” without meaning it?'],
    ['Have you ever kept a crush secret for more than a year?'],
    ['Have you ever cancelled a date because someone better texted?'],
    ['Have you ever lied about how many people you’ve dated?'],
    ['Have you ever gone through a partner’s phone?'],
    ['Have you ever kissed someone to make someone else jealous?'],
    ['Have you ever had feelings for two people at once?'],
    ['Have you ever dated someone mainly because they were good-looking?'],
    ['Have you ever sent a screenshot of a flirty chat to your friends?'],
    ['Have you ever secretly hoped a couple would break up?'],
    ['Have you ever kept an ex’s hoodie on purpose?'],
    ['Have you ever ghosted someone you actually liked?'],
    ['Have you ever pretended to have plans to avoid a second date?'],
    ['Have you ever told someone about a friend’s crush on them?'],
    ['Have you ever dreamt about someone and then acted weird around them?'],
    ['Have you ever looked a date up online before meeting them?'],
    ['Have you ever kept a dating app after saying you deleted it?'],
    ['Have you ever had feelings for your best friend’s partner?'],
    ['Have you ever rewritten a text twenty times before sending it?'],
    ['Have you ever been jealous of an ex’s new relationship?'],
    ['Have you ever pretended to be asleep to avoid a serious talk?'],
  ],
  relationships: [
    ['Would you forgive a partner for cheating once?'],
    ['It’s fine to still follow your exes.', 'ad'],
    ['Couples should share their phone passwords.', 'ad'],
    ['Would you date someone ten years older than you?'],
    ['A little jealousy shows that someone cares.', 'ad'],
    ['Have you ever stayed in a relationship just to avoid being alone?'],
    ['Would you get back together with an ex?'],
    ['Long-distance relationships are worth it.', 'ad'],
    ['Have you ever been in love with someone who never knew?'],
    ['Do you check your partner’s phone?', 'fq'],
    ['Would you move to another country for love?'],
    ['Flirty texting with someone else counts as cheating.', 'ad'],
    ['Have you ever broken up with someone over text?'],
    ['Would you date your best friend?'],
    ['You should tell a friend if their partner is flirting with others.', 'ad'],
    ['Do you compare new partners to your ex?', 'fq'],
    ['Would you want to know if your partner had a crush on someone else?'],
    ['Have you ever had a situationship that lasted longer than a relationship?'],
    ['It’s fine to go on a trip with an ex as friends.', 'ad'],
    ['Would you date someone your parents don’t like?'],
    ['Do you believe in love at first sight?'],
    ['Have you ever said “we’re just friends” when you weren’t?'],
    ['You should split the bill on a first date.', 'ad'],
    ['It’s okay to keep photos of your exes.', 'ad'],
  ],
  awkward: [
    ['Have you ever waved back at someone who wasn’t waving at you?'],
    ['Have you ever called a date by the wrong name?'],
    ['Have you ever sent a text about someone to that same person?'],
    ['Have you ever been caught checking someone out?'],
    ['Have you ever laughed during a serious romantic moment?'],
    ['Have you ever walked into a glass door while trying to look cool?'],
    ['Have you ever leaned in for a kiss that wasn’t happening?'],
    ['Have you ever video-called your crush by accident?'],
    ['Have you ever been left on read by someone you really liked?'],
    ['Has a parent ever read a flirty message over your shoulder?'],
    ['Have you ever forgotten the name of someone you went on a date with?'],
    ['Have you ever tripped in front of your crush?'],
    ['Have you ever posted something just so one person would see it?'],
    ['Have you ever said “you too” when a waiter told you to enjoy your meal?'],
    ['Has your voice ever cracked while you were asking someone out?'],
    ['Have you ever liked your own post by accident?'],
    ['Have you ever pretended to be on the phone to avoid an ex?'],
    ['Have you ever sent a heart to the wrong person?'],
    ['Have you ever been the third wheel on a date?'],
    ['Have you ever cried over someone you only dated for a week?'],
    ['Have you ever overheard someone talking about your love life?'],
    ['Do you replay embarrassing flirty moments at night?', 'fq'],
    ['Have you ever had food in your teeth for an entire date?'],
    ['Have you ever scrolled so far back on someone’s profile it got weird?'],
  ],
};

/** Prompts for an Ask-me link (80 characters at most, like every link prompt). */
const ASKS: Record<AfterDarkTheme, string[]> = {
  flirty: [
    'Tell me your honest first impression of me',
    'Would you date me? Be honest, I’ll never know it’s you',
    'What’s the most attractive thing about me?',
    'Rate my flirting out of 10',
    'Describe your type in three words',
    'Have you ever had a crush on me?',
    'What’s the best pickup line you’ve ever heard?',
    'Tell me something that would make me blush',
    'What would our first date look like?',
    'Which song reminds you of me?',
    'What’s your smoothest move that actually worked?',
    'What compliment do you wish you could give me?',
    'What’s one thing I do that’s secretly cute?',
    'Be honest: am I a good flirt or a terrible one?',
  ],
  confessions: [
    'Confess something you’ve never told me',
    'What’s a secret you think I’d never guess?',
    'Tell me a confession you’d only say anonymously',
    'What do you really think when you see my stories?',
    'What’s something you’ve always wanted to ask me?',
    'What’s the pettiest thing you’ve done for love?',
    'Confess a crush. I won’t know it’s you',
    'What did you think of me when we first met?',
    'What’s your guilty pleasure nobody knows about?',
    'Tell me the one thing you’d never say to my face',
    'What’s your most embarrassing love story?',
    'What’s a secret about your love life?',
    'Be honest: have you ever looked through my old posts?',
    'What’s the boldest thing you’ve never done?',
  ],
  relationships: [
    'What kind of partner do you think I’d be?',
    'Give me your best relationship advice',
    'Would we work as a couple? Why or why not?',
    'What’s your biggest green flag in a partner?',
    'What’s your biggest red flag in a partner?',
    'What’s the worst date you’ve ever been on?',
    'Should I text my ex? Convince me either way',
    'What’s the sweetest thing someone has done for you?',
    'What do you think my love language is?',
    'What type of person do you think I’ll end up with?',
    'What’s your dealbreaker on a first date?',
    'What’s one thing you’d change about how people date?',
    'Tell me about the one that got away',
    'What’s the most romantic thing you’ve ever done?',
  ],
  awkward: [
    'What’s the most awkward thing you’ve seen me do?',
    'Tell me an awkward truth about yourself',
    'What’s your most cringe dating moment?',
    'What’s something awkward you’ve never admitted?',
    'What’s the weirdest thing that’s given you a crush?',
    'What’s an awkward question you’ve always wanted to ask me?',
    'What’s your worst text-to-the-wrong-person story?',
    'What’s the most awkward first kiss story you know?',
    'What’s the strangest thing you find attractive?',
    'What’s an awkward habit you’d only admit anonymously?',
    'Describe your most awkward date in one sentence',
    'What’s the cringiest thing you did for a crush?',
    'What’s the most awkward thing that happened on a first date?',
    'What’s the truth you’d never say out loud?',
  ],
};

const slug = { flirty: 'f', confessions: 'c', relationships: 'r', awkward: 'a' } as const;

export const AFTER_DARK_PROMPTS: AfterDarkPrompt[] = (Object.keys(POLLS) as AfterDarkTheme[]).flatMap((theme) => [
  ...POLLS[theme].map(([text, t], i): AfterDarkPrompt => ({ id: `${slug[theme]}p${i + 1}`, theme, kind: 'poll', text, type: TYPE[t ?? 'yn'] })),
  ...ASKS[theme].map((text, i): AfterDarkPrompt => ({ id: `${slug[theme]}a${i + 1}`, theme, kind: 'ask', text, type: 'custom' })),
]);

/** Answer options for a poll prompt, matching the presets on the Create screen. */
export const PRESETS: Partial<Record<QuestionType, string[]>> = {
  yes_no: ['Yes', 'No'],
  agree_disagree: ['Agree', 'Not sure', 'Disagree'],
  frequency: ['Never', 'Sometimes', 'Often'],
};

/** A few prompts of one kind (and theme), in a stable order for a given seed. */
export function pickPrompts(kind: 'poll' | 'ask', n: number, seed: number, theme?: AfterDarkTheme | null): AfterDarkPrompt[] {
  const pool = AFTER_DARK_PROMPTS.filter((p) => p.kind === kind && (!theme || p.theme === theme));
  if (pool.length === 0) return [];
  const out: AfterDarkPrompt[] = [];
  const step = 5; // coprime with every pool size (14, 24, 56, 96), so a page never repeats a prompt
  const start = Math.abs(Math.floor(seed)) % pool.length;
  for (let k = 0; k < Math.min(n, pool.length); k++) out.push(pool[(start + k * step) % pool.length]);
  return out;
}

/** The prompt in the language on screen (web), so a picked prompt is saved in that language. */
export function localized(text: string): string {
  const lang = (globalThis as { BTLang?: { t?: (s: string) => string } }).BTLang;
  try { return lang?.t ? lang.t(text) : text; } catch { return text; }
}

/** What the content note on the opt-in screen promises, also used in tests. */
export const AFTER_DARK_RULES = {
  allowed: ['Flirty questions', 'Confessions', 'Relationships and dating', 'Awkward truths'],
  never: ['Sexually explicit content', 'Anything about people under 18', 'Violence, drugs or hate', 'Names, numbers or @handles'],
};
