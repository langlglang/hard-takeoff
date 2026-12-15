// one-off: give U.policy a verified source (hand-written U entry, same form as officials/bci/rlenv; not the generated SRC block)
const fs = require('fs'), path = require('path'), f = path.join(__dirname, '..', '..', 'index.html'); let s = fs.readFileSync(f, 'utf8');
const a = "st:'spec',f:'Not real. Officials use chatbots to help draft text, but no AI system writes or passes its own regulation.',s:'No public example',nw:";
if (s.split(a).length !== 2) throw new Error('policy entry not found');
s = s.replace(a, () => "st:'spec',f:'Not real, but the drafting has begun. In 2023 the Brazilian city of Porto Alegre passed an ordinance that a councilman had secretly asked ChatGPT to write, and a Massachusetts state senator used ChatGPT to help write a bill to regulate AI models. A human asked for the text each time, and humans decide what becomes law.',s:'Associated Press via NBC Los Angeles, Nov 2023',url:'https://www.nbclosangeles.com/news/national-international/brazilian-city-enacts-law-that-was-secretly-written-by-chatgpt-sparking-debate/3281145/',nw:");
fs.writeFileSync(f, s); console.log('applied');
