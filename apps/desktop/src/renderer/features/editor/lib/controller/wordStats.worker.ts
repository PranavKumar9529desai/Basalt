interface WordStatsRequest {
  id: number;
  text: string;
}

self.onmessage = (event: MessageEvent<WordStatsRequest>) => {
  const { id, text } = event.data;
  let words = 0;
  const matcher = /\S+/g;
  while (matcher.exec(text) !== null) words++;
  self.postMessage({ id, words, characters: text.length });
};
