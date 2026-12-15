# Worked transformation: Discord Rolodex
The following input and resulting oracles are the worked exercise that defines Delphi v0.2's intended compilation behavior.

## User input (verbatim)
- A chat client that runs in a browser as a plugin. The user should be able to open it with a click of the top nav bar icon, have it open a modal in the current browser window, and then show a Rolodex style vertical wheel of all the saved discord contacts on the left with a search bar above that, and the chat window on the right with formatting bar. User should be able to scroll their mouse wheel to smoothly rotate through the names, and have the DM conversation immediately show up for whatever name is in focus on the left. It needs to allow Discord authentication within the modal itself, inheriting it if the user is already logged in with the browser.

## Result

# Discord Rolodex — Functional and Adversarial Oracles

## I. Functional oracle — The user's visit

**Visitor:** A regular Discord user who wants to maintain conversations with their contacts without leaving whatever they are currently doing in their browser.

**Scene 1 — Opening the client**

The user is browsing an unrelated website when they decide to message a friend. They click the Discord Rolodex icon in the browser toolbar. A modal opens over their current browsing window without navigating away from, reloading, or otherwise disrupting the underlying page.

If the user already has an authorized Discord session available to the client, their account is recognized and their contacts appear. Otherwise, they are presented with the Discord authentication experience within the modal. Upon successful authentication, the modal transitions directly into the chat interface without requiring them to reopen it or manually import their contacts.

**Scene 2 — Finding a contact**

The user sees their saved Discord contacts arranged vertically in a Rolodex-style wheel, with the currently focused contact prominently displayed and neighboring contacts receding above and below it.

They rotate their mouse wheel. The contact list moves smoothly through successive names, with each contact's conversation appearing in the adjacent chat window as that contact comes into focus. No additional click is necessary. The experience feels like flipping through conversations rather than navigating between separate pages.

The user remembers a particular contact's name and begins typing into the search bar. The wheel immediately narrows to matching contacts, retaining its normal scrolling and selection behavior. Clearing the search restores the full contact collection.

**Scene 3 — Having a conversation**

The user settles on a contact. The chat window displays their existing conversation in chronological order, with recognizable authorship, timestamps and message formatting.

They compose a message, using the formatting bar to style portions of the text. The resulting message reflects their intended formatting. When they send it, it appears in the conversation and is received by the intended contact through Discord.

The contact responds using their ordinary Discord client. The reply appears in the Rolodex conversation without requiring a manual refresh.

The user rotates to another contact, exchanges messages with them, and returns to the original conversation. Both conversations retain their respective histories and any unsent compositions without transferring content between them.

**Scene 4 — Returning to browsing**

The user dismisses the modal and resumes their original activity. The underlying webpage remains as they left it.

Later, they open the client while visiting a different website. Their authenticated account, contacts and current conversations are available again. Messages received during the intervening period are reflected accurately.

The client behaves as a persistent communication surface accessible from wherever the user happens to be browsing, rather than a separate destination they must navigate to.

**This visit is successful when** the user can authenticate, locate contacts, browse conversations, exchange formatted messages and return to their original browsing activity without opening the conventional Discord application, managing session credentials manually or learning a new communication workflow.

---

## II. Adversarial oracle — The visitors arrive

### Visit 1 — The impatient multitasker

A user with several hundred Discord contacts opens the client while multiple conversations are active. They spin the contact wheel rapidly, reverse direction abruptly, enter and delete search terms while the wheel is moving, and repeatedly move between contacts whose conversation histories take different amounts of time to become available.

They settle on one contact and immediately begin composing a message.

Throughout this encounter, the wheel remains responsive. Conversations arriving late never replace the conversation belonging to the currently focused contact. The identity displayed in the chat window, the conversation history and the intended message recipient remain consistent with one another.

**Successful resistance:** If a conversation is not yet available, its temporary absence is apparent. The client does not display another person's conversation in its place, send a message to a previously focused contact, freeze during navigation or allow delayed information to override the user's most recent selection.

### Visit 2 — The distracted conversationalist

A user writes a private message to one friend but becomes distracted before sending it. They rotate to another contact, write a different message, receive an incoming reply from a third contact, and accidentally dismiss the modal.

They reopen the client and resume their conversations. They subsequently double-click the send control and dismiss the modal while another message is being transmitted.

Each composition remains associated with its intended recipient. Incoming messages do not commandeer the focused conversation, and dismissal of the modal does not implicitly authorize transmission.

**Successful resistance:** Accidental navigation, repeated input and interrupted interactions do not produce unintended, duplicated or misdirected messages. Unsent compositions remain distinguishable from sent messages, and uncertainty about delivery is never represented as confirmed delivery.

### Visit 3 — The unreliable connection

While the user is exchanging messages, their internet connection becomes intermittent. Discord temporarily becomes unavailable, contact information arrives inconsistently, and an attempted message transmission is interrupted before its outcome can be confirmed.

The user continues navigating their previously available conversations and attempts to reconnect.

The client distinguishes historical information from current information. Previously available conversation content is not destroyed simply because newer information cannot be retrieved. Once connectivity returns, conversations reconcile with their actual state on Discord.

**Successful resistance:** A communication failure remains a communication failure, rather than becoming data loss, fabricated messages, uncontrolled retries or duplicate transmissions. The user is never led to believe a message was delivered when its delivery remains uncertain.

### Visit 4 — The hostile website and malicious contact

The user opens the client while visiting a website controlled by an adversarial party. The underlying website attempts to inspect the modal, retrieve private conversation content, impersonate user interactions and exploit the client's authenticated Discord access.

Meanwhile, a Discord contact sends messages containing deceptive links, malformed formatting, executable-looking content and material deliberately constructed to interfere with the client's interface.

The user reads these messages and continues using the client normally.

**Successful resistance:** The underlying website gains no access to Discord credentials, private contacts, conversation histories or communication capabilities. Received messages remain message content; they cannot execute privileged actions, alter the client's behavior, impersonate its authentication interface or cause unauthorized transmissions. Malicious or unsupported content is rendered harmlessly or withheld without compromising the surrounding conversation.

### Visit 5 — The shared-browser incident

A user authenticates with Discord, uses the Rolodex and subsequently signs out or changes Discord accounts. Another person using the same browser opens the client.

During the encounter, an existing authorization expires or is revoked. Authentication is attempted again, interrupted, and eventually completed using a different Discord account.

The client recognizes changes in authenticated identity. The contact collection, conversation histories and compositions presented to the current user belong exclusively to the account they are authorized to access.

**Successful resistance:** An expired, revoked or unavailable authorization cannot be used to continue accessing private Discord content. Switching accounts never exposes the previous account's conversations or drafts. Failed or abandoned authentication leaves the client unauthenticated rather than partially authorized. Reusing an existing browser session never bypasses Discord's actual authorization requirements.

### Visit 6 — The inhospitable browsing environment

The user opens the client while browsing websites with radically different layouts: a full-screen video player, a complex web application, a page containing overlapping dialogs, and a site with aggressive styling and keyboard shortcuts.

They resize the browser window, change its zoom level, scroll through contacts, compose formatted messages and repeatedly dismiss and reopen the modal.

The client remains a coherent, independently usable interface. Its own controls behave consistently regardless of the underlying website, and interaction with the modal does not inadvertently activate controls on the page beneath it.

**Successful resistance:** The underlying website cannot distort, obscure or commandeer the client. Restricted browser contexts or insufficient display space produce intelligible, recoverable limitations rather than a broken interface or disruption of the user's browsing session.

---

## Joint acceptance condition

The completed client allows the ordinary user's visit to proceed naturally while surviving all six adversarial encounters. Its convenience does not come at the expense of communication integrity, privacy, account isolation or the integrity of the surrounding browsing environment.

The client is not complete merely because it resembles the intended interface. The interface must represent a genuinely functioning Discord communication experience.

---

The authentication oracle deliberately describes the desired observable experience rather than assuming Discord permits every aspect of embedded authentication or browser-session reuse. Establishing feasibility belongs to the implementing agent. The technical implications (race conditions, recipient binding, account isolation, etc.) are inferred by the builder; they are not prescribed implementation methods.
