'use strict';

const { cmd } = require('../arslan');
const { pick } = require('../lib/utils');

const BALL = [
    'Yes, definitely.', 'It is certain.', 'Most likely.', 'Signs point to yes.',
    'Ask again later.', 'Cannot predict now.', "Don't count on it.", 'My sources say no.', 'Very doubtful.'
];
const JOKES = [
    'Why do programmers prefer dark mode? Because light attracts bugs.',
    "I told my computer I needed a break — now it won't stop sending me Kit-Kat ads.",
    "There are 10 types of people: those who understand binary and those who don't.",
    'Why did the developer go broke? He used up all his cache.',
    "A SQL query walks into a bar, sees two tables and asks: 'Can I join you?'"
];
const QUOTES = [
    'The best way to predict the future is to create it.',
    "It always seems impossible until it's done.",
    'Small steps every day lead to big results.',
    'Discipline beats motivation.',
    "Don't watch the clock; do what it does — keep going."
];

cmd({ pattern: 'dice', name: 'dice', alias: ['roll'], category: 'Fun', desc: 'Roll a dice', filename: __filename },
    async (sock, m) => m.reply(`🎲 You rolled a *${1 + Math.floor(Math.random() * 6)}*`));

cmd({ pattern: 'flip', name: 'flip', alias: ['coin'], category: 'Fun', desc: 'Flip a coin', filename: __filename },
    async (sock, m) => m.reply(`🪙 *${Math.random() < 0.5 ? 'Heads' : 'Tails'}*`));

cmd({ pattern: '8ball', name: '8ball', alias: ['ask'], category: 'Fun', desc: 'Ask the magic 8-ball', filename: __filename },
    async (sock, m) => {
        if (!m.text) return m.reply(`Usage: ${m.prefix}8ball will I be rich?`);
        await m.reply(`🎱 ${pick(BALL)}`);
    });

cmd({ pattern: 'joke', name: 'joke', category: 'Fun', desc: 'Get a random joke', filename: __filename },
    async (sock, m) => m.reply(`😂 ${pick(JOKES)}`));

cmd({ pattern: 'quote', name: 'quote', alias: ['motivate'], category: 'Fun', desc: 'Get a motivational quote', filename: __filename },
    async (sock, m) => m.reply(`💬 _${pick(QUOTES)}_`));
