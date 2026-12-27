import { describe, expect, it } from 'vitest';
import { findOfflineIssues } from '../lib/checker/offline';
import { DEFAULT_SETTINGS } from '../lib/settings/schema';

function corrected(text: string) {
  const issues = findOfflineIssues(text, DEFAULT_SETTINGS);
  for (const issue of issues.reverse()) {
    expect(text.slice(issue.start, issue.end)).toBe(issue.original);
    expect(typeof issue.replacement).toBe('string');
    text = text.slice(0, issue.start) + issue.replacement + text.slice(issue.end);
  }
  return text;
}

describe('everyday writing in the offline checker and demo', () => {
  it.each([
    ['I dont know if youre free tomorow.', "I don't know if you're free tomorrow."],
    ['Im sorry, i didnt recieve your mesage.', "I'm sorry, I didn't receive your message."],
    ['Its a nice day, isnt it?', "It's a nice day, isn't it?"],
    ['I cant see the attachment. I wont be there.', "I can't see the attachment. I won't be there."],
    ['She dont have time. They doesn’t either.', "She doesn't have time. They don’t either."],
    ["She don't understand the question.", "She doesn't understand the question."],
    ['I hope your well and enjoying the weekend.', "I hope you're well and enjoying the weekend."],
    ['Their going to the cinema. Your the best!', "They're going to the cinema. You're the best!"],
    ['There is two options. These was my favourites.', 'There are two options. These were my favourites.'],
    ['This are an useful change.', 'This is a useful change.'],
    ['It took a hour to find a honest answer.', 'It took an hour to find an honest answer.'],
    ['She has an university place and an one-off grant.', 'She has a university place and a one-off grant.'],
    ['Hi,thanks for your respose!How are you?', 'Hi, thanks for your response! How are you?'],
    ['I sent a email on Wendesday.', 'I sent an email on Wednesday.'],
    ['One peice of advice,please.', 'One piece of advice, please.'],
    ['She walk to school. They goes by bike.', 'She walks to school. They go by bike.'],
    ['My friend know the answer. The results is here.', 'My friend knows the answer. The results are here.'],
    ['Our two trains has arrived. We seen the sign.', 'Our two trains have arrived. We saw the sign.'],
    ['I have wrote the report. Sam has just went home.', 'I have written the report. Sam has just gone home.'],
    ["The cat licked it's paws. I saw you over their.", 'The cat licked its paws. I saw you over there.'],
    ["Have you lost you're keys? We might loose access.", 'Have you lost your keys? We might lose access.'],
    ['Their dog is bigger then my dog.', 'Their dog is bigger than my dog.'],
    ['Keep @their is as written but change teh typo.', 'Keep @their is as written but change the typo.'],
  ])('corrects %s without overlaps or a second round of fixes', (text, expected) => {
    expect(corrected(text)).toBe(expected);
    expect(corrected(expected)).toBe(expected);
  });

  it.each([
    'The constructor is part of a class. Its constructor was updated.',
    'I work in appsec. Check the hostname on the frontend and the backend.',
    'Our devops team added mitigations to the repo before the rollout.',
    'The codebase uses an async linter. Read the changelog for the config update.',
    'He and she have a copy. Does she have time for a coffee?',
    'One of the children is here. The number of people is growing.',
    'Having two children is a lot of work. The price of my two tickets is £12.',
    'Two hours is enough. Five miles is too far. Three pounds is plenty.',
    'I saw my friend walk home. She read the book yesterday.',
    'Should he go now? I recommend that she take the train.',
    'Everyone come and have a look. Somebody help me!',
    'The team work well together. What she does is up to her.',
    'What we are are volunteers. I know that that was intentional.',
    'I appreciate your welcome. Thanks for your welcome email.',
    'The cat licked its paws. It’s looking for its favourite toy.',
    'I have a one-way ticket. I need an onion, a uniform and an umbrella.',
    'The total was £1,200.45. It was a 2.5 per cent increase.',
    'I wonder if their going to the concert would help.',
    'The key is ./their is not a command. Run ../recieve and /tmp/teh/file.txt.',
    'The sample is ```text\nWe should of stayed.\nDont change teh text.\n```',
    'Contact dont@example.net or check https://example.net/youre?teh=1.',
  ])('leaves %s alone', text => expect(findOfflineIssues(text, DEFAULT_SETTINGS)).toEqual([]));
});
