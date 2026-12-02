// The most frequent English words. Typed correctly, many of them also decode to a
// dictionary word when read as shifted ("in" → "om", "we" → "er", "of" → "id"/"pg").
// A sentence with no shifted word in it would send them all to the model, so a
// common word is kept as typed unless a neighbouring word was shifted.
export const COMMON_WORDS = new Set(`
a about after again all also am an and any are as at back be because been before
being but by can come could day did do does done down each even first for from get
give go going good got had has have he her here him his how i if in into is it its
just know last like little long look made make man many may me more most much must
my new no not now of off ok old on one only or other our out over own people right
said same say see she should so some still such take than that the their them then
there these they thing think this those through time to too two up us use very want
was way we well were what when where which while who why will with work would year
yes yet you your
`.trim().split(/\s+/));
