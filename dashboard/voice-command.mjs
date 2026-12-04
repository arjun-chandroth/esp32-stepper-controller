const small = "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const digits = ["zero", ...small.slice(0, 9)];
const tens = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");

function belowHundred(words) {
  const smallValue = small.indexOf(words) + 1;
  if (smallValue) return smallValue;
  const [first, second, extra] = words.split(" ");
  const tensIndex = tens.indexOf(first);
  const unitsIndex = small.slice(0, 9).indexOf(second);
  if (tensIndex < 0 || extra || (second && unitsIndex < 0)) return NaN;
  return (tensIndex + 2) * 10 + (second ? unitsIndex + 1 : 0);
}

function belowThousand(words) {
  const hundreds = /^(one|two|three|four|five|six|seven|eight|nine) hundred(?: (?:and )?(.+))?$/.exec(words);
  if (!hundreds) return belowHundred(words);
  return (small.indexOf(hundreds[1]) + 1) * 100 +
    (hundreds[2] ? belowHundred(hundreds[2]) : 0);
}

function parseRate(words) {
  if (/^(?:[0-9]{1,4}|[1-2],[0-9]{3})$/.test(words)) {
    return Number(words.replace(",", ""));
  }
  const spokenDigits = words.split(" ").map(word => word === "oh" ? 0 : digits.indexOf(word));
  if (spokenDigits.length >= 2 && spokenDigits.length <= 4 &&
      spokenDigits[0] > 0 && spokenDigits.every(digit => digit >= 0)) {
    return Number(spokenDigits.join(""));
  }
  const shortHundreds = /^(one|two|three|four|five|six|seven|eight|nine) (.+)$/.exec(words);
  if (shortHundreds) {
    const remainder = belowHundred(shortHundreds[2]);
    if (remainder >= 10) return (small.indexOf(shortHundreds[1]) + 1) * 100 + remainder;
  }
  if (words === "two thousand") return 2000;
  const thousand = /^one thousand(?: (?:and )?(.+))?$/.exec(words);
  if (thousand) return 1000 + (thousand[1] ? belowThousand(thousand[1]) : 0);
  return belowThousand(words);
}

export function parseVoiceCommand(transcript) {
  const phrase = transcript.toLowerCase().trim().replace(/[.!?]+$/, "")
    .replace(/([a-z])[-–]([a-z])/g, "$1 $2").replace(/\s+/g, " ");
  if (/^stop(?: (?:the )?motor)?$/.test(phrase)) return { type: "stop" };

  const match = /^(?:go|run)(?: at)? (.+) pulses per second (clockwise|counter ?clockwise|anti ?clockwise)(?: direction)?$/.exec(phrase);
  if (!match) return null;
  const rate = parseRate(match[1]);
  if (!Number.isInteger(rate) || rate < 50 || rate > 2000) return null;
  return { type: "run", rate: match[2] === "clockwise" ? rate : -rate };
}
