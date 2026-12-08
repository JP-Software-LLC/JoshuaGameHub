// Kid-safe usernames: nicknames with rude words are refused (the caller falls back to a safe name).
// Two lists, to avoid blocking real names (Cassie, Dickens, Hello, Diego…):
//  STRONG: blocked anywhere in the name, even hidden ("xXfuckXx", "f.u.c.k", "5h1t").
//  WORDS:  blocked only as a whole word ("ass", "sex", "poop").
"use strict";
const STRONG=["fuck","fuk","fck","shit","cunt","bitch","biatch","nigg","nigga","fag","slut","whore","porn","penis","vagina","dildo","boob","nazi","hitler","retard","pussy","jizz","wank","twat","horny","sexy"];
const WORDS=["ass","asses","arse","sex","tit","tits","dick","dicks","poop","pee","butt","butts","fart","gay","homo","kkk","kill","die","dumb","stupid","idiot","ugly","fat","loser","suck","sucks","damn","hell","crap","wtf","stfu","nude","naked","hate","weed","drunk","rape","kys","cock"];
const LEET={ "0":"o","1":"i","!":"i","3":"e","4":"a","@":"a","5":"s","$":"s","7":"t","8":"b","9":"g" };
const norm=s=>String(s||"").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g,"").replace(/[0-9!@$]/g,ch=>LEET[ch]||ch);
const squash=s=>s.replace(/[^a-z]/g,"").replace(/(.)\1{2,}/g,"$1");      // "fuuuuck" → "fuck" (doubles kept: "Shiitake" is fine)
function isRude(name){
  const n=norm(name), flat=n.replace(/[^a-z]/g,""), sq=squash(n);
  if (STRONG.some(w=>flat.includes(w)||sq.includes(squash(w)))) return true;
  const words=n.split(/[^a-z]+/).filter(Boolean);
  return words.some(w=>WORDS.includes(w)||WORDS.includes(w.replace(/(.)\1+/g,"$1")));
}
module.exports={ isRude };
