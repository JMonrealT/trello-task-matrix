'use strict';

const MatrixTrelloData = (() => {
  const pageSize = 1000;
  const apiKeyStorage = 'trello-task-matrix-public-api-key';
  const validKey = key => /^[a-f0-9]{32}$/i.test(key ?? '');

  function publicKey() {
    try {
      const key = localStorage.getItem(apiKeyStorage);
      return validKey(key) ? key : '';
    } catch {
      return '';
    }
  }

  async function boardLists(t) {
    const lists = await t.lists('id', 'name');
    if (!Array.isArray(lists) || lists.some(list => typeof list?.name !== 'string')) {
      throw new Error('Missing Trello list metadata');
    }
    return lists;
  }

  async function listCards(listId, apiKey, token, fields) {
    if (!/^[a-f0-9]{24}$/i.test(listId) || !/^[a-z0-9._~-]+$/i.test(token)) {
      throw new Error('Invalid Trello list or authorization');
    }
    const url = new URL('https://api.trello.com/1/lists/' + listId + '/cards');
    url.search = new URLSearchParams({filter: 'open', fields, limit: pageSize, sort: '-id'});
    const result = [];
    let page;
    do {
      const response = await fetch(url, {
        method: 'GET', credentials: 'omit', cache: 'no-store', redirect: 'error',
        signal: AbortSignal.timeout(20000),
        headers: {Accept: 'application/json', Authorization: 'OAuth oauth_consumer_key="' + apiKey + '", oauth_token="' + token + '"'},
      });
      if (!response.ok) {
        const error = new Error('Trello rejected the list request');
        error.status = response.status;
        throw error;
      }
      page = await response.json();
      if (!Array.isArray(page) || page.some(card => card?.idList !== listId)) {
        throw new Error('Unexpected cards in the list response');
      }
      result.push(...page);
      if (page.length < pageSize) break;
      const cursor = page.at(-1)?.id;
      if (!/^[a-f0-9]{24}$/i.test(cursor ?? '') || cursor === url.searchParams.get('before')) {
        throw new Error('Invalid card pagination cursor');
      }
      url.searchParams.set('before', cursor);
    } while (true);
    return result;
  }

  return {apiKeyStorage, validKey, publicKey, boardLists, listCards};
})();
