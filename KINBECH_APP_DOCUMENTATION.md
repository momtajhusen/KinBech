# KinBech App Documentation

KinBech Nepal ka local marketplace hai. Log nearby items dekhte hain, chat karte hain, call karte hain, aur milkar deal karte hain. Ye shipping store nahi hai. Price NPR mein dikhti hai.

---

## How to use this document

Naya feature idea dene se pehle ye file padho.

- Table of contents se us role ya section par jao jahan idea fit hota hai.
- **IMPLEMENTED** likha hai to wo feature, screen, ya page pehle se app mein hai. Use dobara suggest mat karo.
- **NOT IMPLEMENTED** likha hai to wo cheez app mein nahi hai. Abhi sirf Journal is status par hai.
- Master Checklist se jaldi scan karo. Detail ke liye usi section ke H3 padho.
- Sirf wahi idea do jo is file mein nahi hai.

### Status convention

| Mark | Meaning |
|---|---|
| **IMPLEMENTED** | Feature, screen, ya admin page code mein hai. Dobara suggest mat karo. |
| **NOT IMPLEMENTED** | Placeholder. Feature app mein nahi hai. |

Har feature line aise padho: **IMPLEMENTED** — naam — kya hota hai.

### Table of contents

1. [How to use this document](#how-to-use-this-document)
2. [Buyer](#buyer)
3. [Individual Seller](#individual-seller)
4. [Store Seller](#store-seller)
5. [Field Agent](#field-agent)
6. [AI](#ai)
7. [Website](#website)
8. [Super Admin](#super-admin)
9. [Backend](#backend)
10. [Languages](#languages)
11. [Journal](#journal)
12. [Master Checklist](#master-checklist)

---

## Buyer

Buyer nearby listings dekhta hai, save karta hai, chat karta hai, call karta hai, aur deal karta hai.

### Home

- **IMPLEMENTED** — Home feed — buyer nearby listings dekh sakta hai.
- **IMPLEMENTED** — Location choose — current location ya manually area set kar sakta hai.
- **IMPLEMENTED** — Category shortcuts — home se categories aur listings khol sakta hai.
- **IMPLEMENTED** — Search entry — home se search shuru kar sakta hai.
- **IMPLEMENTED** — Photo search entry — home se photo lekar search shuru kar sakta hai.
- **IMPLEMENTED** — Home collections — Urgent Sell, Trending, Picked for you, Just listed, Budget, Recently viewed.
- **IMPLEMENTED** — Flash deals rail — home par limited-time deals dikhti hain.
- **IMPLEMENTED** — Local Deal Map entry — home se map khul sakta hai.

### Explore aur categories

- **IMPLEMENTED** — Explore listings — buyer filters ke saath items browse kar sakta hai. Nayi category pehli baar khulne par items aane tak loading dikhti hai.
- **IMPLEMENTED** — Explore sellers tab — shops aur individual sellers browse kar sakta hai. Sellers page-by-page load hote hain, neeche scroll karne par agla page aata hai. Seller filters aur rating order server par lagte hain.
- **IMPLEMENTED** — All categories — saari categories ek jagah dekh sakta hai.
- **IMPLEMENTED** — Category counts — category ke saath listing count dikhta hai.

### Search

- **IMPLEMENTED** — Text search — buyer naam ya keyword se listing dhoondh sakta hai.
- **IMPLEMENTED** — Search suggestions — type karte waqt suggestions milte hain.
- **IMPLEMENTED** — Recent searches — pehle ki searches dobara chala sakta hai.
- **IMPLEMENTED** — Voice search — bolkar listing search kar sakta hai.
- **IMPLEMENTED** — Image search — photo se milti listings dhoondh sakta hai.
- **IMPLEMENTED** — Search results — matching items list mein dikhte hain. Nearby aur radius search database ke geospatial index se chalti hai, isliye paas ka purana item bhi milta hai. Sellers tab mein sellers page-by-page aate hain.
- **IMPLEMENTED** — Live demand event — flag `liveDemand` default off. Buyer search submit kare (keyboard, recent search, voice, ya Home/All Categories se query) to signed-in buyer ka normalized query, category, lagbhag 1 km location, aur time save hota hai. Typing pause se demand nahi banti. Same buyer aur same item 24 ghante mein ek baar. Phone, email, ya prohibited query save nahi hoti. Buyer id store ko nahi bheji jati.
- **IMPLEMENTED** — Live demand matching — flag on ho to radius ke andar stores GREEN (item stock mein), YELLOW (usi category ka similar item), ya RED (category bechte hain lekin item nahi) classify hote hain. Radius default 5 km.
- **IMPLEMENTED** — Live demand alerts — naya demand event sirf 3 sabse paas GREEN stores ko turant batata hai. Text: "Someone about 1 km away is looking for a Type-C charger." Mute, cooldown, aur daily limit lagte hain. Buyer ka naam, phone, exact location, aur user id store ko nahi jati.
- **IMPLEMENTED** — Store reply — GREEN/YELLOW store Yes, come over dabaye to buyer ko store, item, price, aur distance dikhta hai. Search submit par buyer ko bataya jata hai ki search nearby stores se anonymous share ho sakti hai.

### Map

- **IMPLEMENTED** — Deal area map — buyer map par listings aur deal areas dekh sakta hai. Listing markers geospatial index se sabse paas wale aate hain.
- **IMPLEMENTED** — Save deal area — map area save karke deal alerts le sakta hai.
- **IMPLEMENTED** — Safe meetup spots — public milne ki jagah dekh sakta hai.

### Listing detail

- **IMPLEMENTED** — Item detail — photos, video, price, condition, location, aur seller info dikhti hai. Group buy, seller profile, aur visit shop compact icon buttons hain, taaki description upar dikhe.
- **IMPLEMENTED** — Variant picker — store item ke variants choose kar sakta hai.
- **IMPLEMENTED** — Chat from listing — buyer listing se seller ko chat kar sakta hai.
- **IMPLEMENTED** — Call from listing — buyer seller ko in-app call kar sakta hai.
- **IMPLEMENTED** — Wishlist from listing — item save kar sakta hai.
- **IMPLEMENTED** — Similar items — listing se milte items khol sakta hai.
- **IMPLEMENTED** — Store share link — store listing ka short link share ho sakta hai.
- **IMPLEMENTED** — Report listing or user — buyer report kar sakta hai.

### Saved aur history

- **IMPLEMENTED** — Wishlist — saved listings ek jagah dikhti hain.
- **IMPLEMENTED** — Recently viewed — pehle dekhe items dobara khul sakte hain.
- **IMPLEMENTED** — My purchases — sirf wahi deals dikhti hain jinka deal record completed hai aur jisme user buyer tha. Deal ki amount aur date dikhti hai.

### Chat

- **IMPLEMENTED** — Chat list — saari conversations dikhti hain.
- **IMPLEMENTED** — Text chat — buyer aur seller message bhej sakte hain.
- **IMPLEMENTED** — Edit and delete message — message badal ya hata sakte hain.
- **IMPLEMENTED** — Voice message — chat mein voice note bhej sakte hain.
- **IMPLEMENTED** — Offer and counter — chat mein price offer kar sakte hain.
- **IMPLEMENTED** — Meetup confirm — milne ka time chat mein confirm ho sakta hai.
- **IMPLEMENTED** — Share meetup spot — chat mein safe place share ho sakti hai.
- **IMPLEMENTED** — Deal status — chat se deal complete ya cancel mark ho sakti hai.
- **IMPLEMENTED** — Quick replies — ready short replies ek tap mein bhej sakte hain.
- **IMPLEMENTED** — Chat safety tips — safe deal ke tips padh sakte hain.
- **IMPLEMENTED** — Live chat updates — naye messages, read receipts, aur typing websocket se turant aate hain. Backup refresh dheema hai aur sirf tab chalta hai jab app aur chat screen khuli ho.

### Calls

- **IMPLEMENTED** — In-app call — buyer aur seller app ke andar call kar sakte hain.
- **IMPLEMENTED** — Incoming call — call aane par screen dikhti hai. Call updates websocket aur push se aate hain.
- **IMPLEMENTED** — Mute and speaker — call ke dauran mute aur speaker use kar sakte hain.
- **IMPLEMENTED** — Daily call minutes — roz free call time dikhta hai.

### Profiles

- **IMPLEMENTED** — Seller profile — individual seller ke items aur reviews dikhte hain.
- **IMPLEMENTED** — Shop profile — store ke items, reviews, chat, call, aur directions milte hain.
- **IMPLEMENTED** — Follow shop — buyer store follow kar sakta hai.
- **IMPLEMENTED** — Showroom — store catalog alag screen par dikhta hai.
- **IMPLEMENTED** — Scan store QR — QR scan karke store khul sakta hai.

### Reviews, reports, notifications

- **IMPLEMENTED** — Rate and review — deal ke baad rating de sakte hain. Ek hi user wahi review text dobara submit nahi kar sakta.
- **IMPLEMENTED** — Meetup safety feedback — meetup spot safe tha ya nahi, ye bata sakte hain.
- **IMPLEMENTED** — Report or block user — user report ya block ho sakta hai.
- **IMPLEMENTED** — Notifications — chat, call, listing, aur deal updates milte hain. App khuli ho to websocket se turant update hote hain.
- **IMPLEMENTED** — Push rules — `pushRules` flag on hone par essential alerts turant jaate hain, light alerts din mein seemit rehte hain, aur chat text lock screen par tabhi dikhta hai jab user allow kare. Default off.

### Extra buyer screens

- **IMPLEMENTED** — Group buy — group deal join kar sakte hain.
- **IMPLEMENTED** — Flash deal — limited-time deal dekh sakte hain.
- **IMPLEMENTED** — Store check-in — store QR se check-in kar sakte hain.
- **IMPLEMENTED** — Check-in history — pehle ke check-ins dekh sakte hain.
- **IMPLEMENTED** — Leaderboard — ranking dekh sakte hain.
- **IMPLEMENTED** — Badges — earned badges dekh sakte hain.

### Account

- **IMPLEMENTED** — Google sign-in — buyer Google se login kar sakta hai.
- **IMPLEMENTED** — Profile setup and edit — naam aur profile details set kar sakta hai.
- **IMPLEMENTED** — Language — English, Hindi, ya Nepali choose kar sakta hai.
- **IMPLEMENTED** — Currency display — display currency choose kar sakta hai.
- **IMPLEMENTED** — Dark mode — light ya dark theme choose kar sakta hai.
- **IMPLEMENTED** — Saved addresses — addresses save kar sakta hai.
- **IMPLEMENTED** — Payment methods — eSewa, Khalti, bank, cash jaise labels save kar sakta hai.
- **IMPLEMENTED** — Wallet — wallet balance dekh sakta hai. Sales aur purchases sirf completed deal records se, deal ki amount ke saath gine jaate hain.
- **IMPLEMENTED** — Invite friends — referral code share kar sakta hai.
- **IMPLEMENTED** — Privacy and blocked users — privacy settings aur blocked list dekh sakta hai.
- **IMPLEMENTED** — Signed-in devices — active sessions dekh aur device sign out kar sakta hai.
- **IMPLEMENTED** — Multiple accounts on one phone — doosre account ka QR scan karke us phone par account add hota hai, aur accounts switch ho sakte hain. Switch ke waqt net na ho to app dobara try karti hai aur saved account phone par rehta hai. Account tabhi hatta hai jab server session ko invalid bataye.
- **IMPLEMENTED** — Account QR — signed-in user 3 minute wala one-time QR dikhata hai, jise doosra phone scan karke yeh account add karta hai.
- **IMPLEMENTED** — Download my data — apna data file download kar sakta hai.
- **IMPLEMENTED** — Delete account — account deletion request kar sakta hai.
- **IMPLEMENTED** — Help, contact, legal pages — support aur policy padh sakta hai.
- **IMPLEMENTED** — About aur Play Store review — Profile (guest, buyer, individual seller, store seller), apni Seller Profile, apni Shop Profile, Agent Home, aur Admin More par About section hai. Review KinBech dabane par app ke andar review sheet khulti hai. English aur Nepali mein 4-4 chhote review suggestions hain. User 1 se 5 star rating chunta hai aur review likhta hai, ya suggestion ke copy icon se text bharta aur copy karta hai. Sheet ka Review KinBech button rating aur text save karta hai, text copy karta hai, aur Play Store ka reviews section kholta hai, jahan user paste karta hai. Wahi user wahi text dobara de to app batati hai ki review pehle se diya ja chuka hai. Guest ka record phone par rehta hai.
- **IMPLEMENTED** — Offline saved data — pehle load hua data offline bhi dikh sakta hai.
- **IMPLEMENTED** — Tester mode — tester account private test marketplace dekhta hai.

### Buyer screens

Har screen ke liye naam, role, kya dikhta hai, aur user kya karta hai.

#### Splash

- Role: buyer, individual seller, store seller, admin
- UI: KinBech logo aur brand naam.
- Flow: app khulti hai, logo dikhta hai, phir onboarding, login, profile setup, home, ya admin panel par le jati hai.
- **IMPLEMENTED** — App icon — phone home screen par naya KinBech mark dikhta hai. iOS icon full green square hai, aur Android adaptive icon par mark safe area ke andar hai, isliye install ke baad mark kisi side se cut nahi hota.

#### Developer Options

- Role: buyer, individual seller, store seller
- UI: security check title, teen steps, Open Developer Settings button, Check again button.
- Flow: phone par developer options on hon to ye screen app ki jagah dikhti hai. User settings kholta hai, options band karta hai, wapas aata hai.

#### Onboarding

- Role: buyer
- UI: chaar slides — Buy nearby, Sell fast, Safe deals, Trusted. Skip, Next, Get Started.
- Flow: pehli baar app kholne par user slides swipe karta hai, skip karta hai, ya Get Started dabata hai.

#### Login

- Role: buyer, individual seller, store seller, admin
- UI: logo, welcome text, perks, Continue with Google, terms links.
- Flow: user Google account choose karta hai. Naya user profile setup par jata hai. Admin admin panel par jata hai. Baaki home par.

#### Profile Setup

- Role: buyer, individual seller, store seller
- UI: photo, naam, phone, location. Individual ya Store choice. Store ho to shop name, category, address, hours, PAN/VAT.
- Flow: login ke baad naya user details bharta hai, save karta hai, home par aata hai.

#### Main Tabs

- Role: buyer, individual seller, store seller
- UI: neeche Home, Explore, Sell, Chats, Profile.
- Flow: signed-in user in tabs se app ke main kaam karta hai.

#### Home

- Role: buyer
- UI: greeting, area picker, search, camera photo search, map button, categories, flash deals, urgent, trending, picked for you, pinned sellers, just listed, budget, recently viewed, sell banner.
- Flow: buyer area choose karta hai, collection kholta hai, item tap karta hai, search karta hai, ya Sell par jata hai.

#### Explore

- Role: buyer
- UI: Products aur Sellers tabs, search, voice, filters, category chips, pinned stores, featured/popular/nearby sellers.
- Flow: buyer products ya sellers browse karta hai, filter lagata hai, item ya seller profile kholta hai. Category pehli baar choose karne par pehle loading aati hai, phir us category ke items. Flag on ho aur buyer search submit kare to anonymous demand event ban sakta hai. Typing pause demand nahi banata.

#### Post (Sell tab)

- Role: individual seller, store seller
- UI: seller type ke hisaab se Individual Post Listing ya Shop Post Listing.
- Flow: Sell tab dabane par sahi listing form khulta hai.

#### Chats (Chat list)

- Role: buyer, individual seller, store seller
- UI: conversations, unread count, filters, call minutes pill.
- Flow: user chat tap karta hai, conversation khulti hai.

#### Profile

- Role: buyer, individual seller, store seller
- UI: guest ho to login card. Member ho to photo, stats, badges, listings, purchases, wallet, wishlist, check-in, leaderboard, recently viewed, settings, About section with Play Store review.
- Flow: user apna account manage karta hai aur related screens kholta hai. Shop account par store shortcuts dikhte hain.

#### All Categories

- Role: buyer
- UI: Products aur Sellers tabs, category search, counts.
- Flow: user category choose karta hai, us category ke items ya sellers khulte hain.

#### Search Results

- Role: buyer
- UI: search box, recent searches, voice, photo search results, filters, sort, grid/list, item aur store results.
- Flow: user type karta hai, bolta hai, ya photo deta hai. Results tap karke item kholta hai. Search submit par, flag on ho to, demand event save ho sakta hai. Type karte waqt pause par nahi. Search results par likha hai ki submitted search nearby stores se anonymous share ho sakti hai.

#### Deal Area Map

- Role: buyer
- UI: map, radius, nearby deal markers, selected item card, save area.
- Flow: user map ghumata hai, deal tap karta hai, item kholta hai, area save kar sakta hai.

#### Item Detail

- Role: buyer, seller
- UI: photo gallery, video, price, condition, variants, stock, compact seller row, compact group buy / profile / visit shop icon buttons, chat, call, wishlist, share, map, safety tips, related items, group buy/flash deal banners.
- Flow: buyer item dekhta hai, save karta hai, chat ya call karta hai, seller profile kholta hai.

#### Similar Products

- Role: buyer, individual seller, store seller
- UI: cover photo, AI ne kya dekha, similar matches, price verdict, filters.
- Flow: listing photo se milte products aur nearby price range dikhti hai. User match tap karta hai.

#### Wishlist (Saved Items)

- Role: buyer
- UI: saved items, search, voice, filters, list/grid.
- Flow: user saved item kholta hai ya heart hata kar unsaved karta hai.

#### Recently Viewed

- Role: buyer
- UI: pehle dekhe items ki grid, Clear button.
- Flow: user item dobara kholta hai ya history clear karta hai.

#### My Purchases

- Role: buyer
- UI: completed deals ki list, deal amount, date, aur Bought label.
- Flow: user purchase tap karke item kholta hai.

#### Chat

- Role: buyer, individual seller, store seller
- UI: messages, pinned item, deal room, offers, meetup, safe spot, voice note, quick replies, safety banner, call button.
- Flow: user message, offer, meetup, ya voice note bhejta hai. Deal complete mark karta hai. Call shuru kar sakta hai.

#### Call

- Role: buyer, individual seller, store seller
- UI: caller photo/naam, status, listing card, Answer, Decline, Mute, Speaker, End call, daily time left.
- Flow: outgoing call ring hoti hai. Incoming call Answer ya Decline. Baat ke baad End call.

#### Notifications

- Role: buyer, individual seller, store seller
- UI: all/unread, category chips, notification cards, mark read, delete, call back.
- Flow: user alert tap karta hai, related chat, item, shop, listings, ya live demand board khulti hai.

#### Seller Profile

- Role: buyer
- UI: seller photo, naam, location, listings, chat, call, report. Apni profile par app ka About aur review section.
- Flow: buyer seller ke items dekhta hai, chat ya call karta hai.

#### Shop Profile

- Role: buyer, store seller
- UI: cover, logo, hours, products, reviews, about. Buyer: chat, call, directions, follow, showroom. Owner: Add, Edit, Stats, Report, QR, app ka About aur review section.
- Flow: buyer store browse karta hai. Owner store manage karta hai.

#### Showroom

- Role: buyer, store seller
- UI: cover, follow, items, categories, share. Owner cover edit kar sakta hai.
- Flow: buyer store catalog dekhta hai aur follow karta hai.

#### Scan Store QR

- Role: buyer
- UI: camera frame, flashlight, scan hint.
- Flow: user shop wall ka QR scan karta hai, store profile khulti hai.

#### Rate Review

- Role: buyer
- UI: stars, tags, review text, meetup spot safe question.
- Flow: deal ke baad user rating deta hai aur review submit karta hai. Wahi review text pehle diya ho to app batati hai ki review pehle se diya ja chuka hai.

#### Report Block User

- Role: buyer, seller
- UI: reasons, details, block toggle, Submit.
- Flow: user listing ya person report karta hai, chahe to block bhi karta hai.

#### Group Buy

- Role: buyer, seller
- UI: item, target, countdown, joined buyers, join/start/cancel buttons. Item detail par compact Group buy icon button.
- Flow: buyer group join karta hai. Seller ya buyer group buy chala sakta hai.

#### Flash Deal

- Role: buyer, seller
- UI: live deal price, countdown, savings. Owner deal start/stop kar sakta hai.
- Flow: buyer deal price dekhta hai. Seller limited-time price set karta hai.

#### Check-in

- Role: buyer, store seller
- UI: Scan QR tab, History tab, torch, reward result, visit totals.
- Flow: buyer shop check-in QR scan karta hai, reward milta hai, history dekhta hai.

#### Leaderboard

- Role: buyer, seller
- UI: Top sellers / Top buyers, metrics, month, ranks.
- Flow: user ranking dekhta hai.

#### Badges

- Role: buyer, seller
- UI: earned badges, tiers, progress.
- Flow: user apne badges dekhta hai.

#### Safe Meetup Spots

- Role: buyer, seller
- UI: map, search, radius, spot list, directions, share.
- Flow: user public spot choose karta hai. Chat se aaye to spot chat mein share hota hai.

#### Info

- Role: buyer, seller
- UI: Stay Safe tips ya Safe Buying & Selling article.
- Flow: user safety points padhta hai, Help Center khol sakta hai.

#### Settings

- Role: buyer, individual seller, store seller
- UI: account rows, notifications, daily updates, Messages and calls, Offers, Price drops, Listing status, Shop updates, Tips and summaries, lock-screen chat preview, language, dark mode, currency, support, legal, logout, logout all devices.
- Flow: user preference badalta hai ya related screen kholta hai. Type switch band hone par us type ka push nahi jata jab `pushRules` on ho.

#### Edit Profile

- Role: buyer, individual seller
- UI: photo, naam, bio, location.
- Flow: user details badalta hai aur save karta hai. Shop account Edit Shop par jata hai.

#### Accounts on this phone

- Role: buyer, seller
- UI: saved accounts, Show my QR, Scan account QR, signed-in device count.
- Flow: account wala user apne phone par QR dikhata hai. Doosra phone scan karta hai. Scan ke baad dono accounts us phone par rehte hain aur switch ho sakte hain. QR 3 minute mein expire hota hai aur ek hi baar chalta hai.

#### Privacy

- Role: buyer, seller
- UI: phone/location visibility, blocked users, reports, signed-in devices, data download, delete account, legal links.
- Flow: user privacy set karta hai. Signed-in devices list mein current account ke login devices dikhte hain, aur doosre device ko yahin se sign out kar sakta hai. Data nikalta hai, ya account delete karta hai.

#### Language Select

- Role: buyer, seller
- UI: English, Nepali, Hindi.
- Flow: user language tap karta hai, app turant us language mein ho jati hai.

#### Currency Select

- Role: buyer, seller
- UI: currency list, NPR recommended note.
- Flow: user display currency choose karta hai. Sellers price NPR mein hi rakhte hain.

#### Saved Addresses

- Role: buyer, seller
- UI: address list, Home/Work/Meetup/Other labels, add/edit sheet, default switch.
- Flow: user address save, edit, ya default set karta hai.

#### Payment Methods

- Role: buyer, seller
- UI: cash, eSewa, Khalti, IME Pay, bank. Add, edit, copy, preferred.
- Flow: user meetup payment labels save karta hai.

#### Wallet

- Role: buyer, seller
- UI: balance, hide amounts, earned/spent, insights, boost credits, payment IDs, quick links.
- Flow: user completed deal records ka hisaab dekhta hai.

#### Invite Friends

- Role: buyer, seller
- UI: invite code, link, share, apply code, friends joined, history, FAQ.
- Flow: user code share karta hai. Dono ko boost milta hai jab friend goal poora kare.

#### Help Support

- Role: buyer, seller
- UI: search, voice, topics, FAQ, contact.
- Flow: user sawal dhoondhta hai, jawab padhta hai, Contact Us khol sakta hai.

#### Contact Us

- Role: buyer, seller
- UI: help center link, email, ticket form, purane tickets.
- Flow: user ticket bhejta hai aur reply/status dekhta hai.

#### Legal Hub

- Role: buyer, seller
- UI: privacy, terms, permissions, community, deletion, refund, child safety links.
- Flow: user document tap karta hai.

#### Legal Document

- Role: buyer, seller
- UI: document title aur sections.
- Flow: user policy padhta hai.

#### Terms

- Role: buyer, seller
- UI: Terms & Conditions.
- Flow: user terms padhta hai.

#### Privacy Policy

- Role: buyer, seller
- UI: Privacy Policy.
- Flow: user privacy policy padhta hai. Policy mein likha hai ki submitted search nearby stores se anonymous share ho sakti hai, aur store ko naam, phone, exact location, ya user ID nahi milti.

#### Tester Mode

- Role: tester buyer/seller
- UI: tester on/off status, kya badalta hai.
- Flow: tester dekhta hai ki account test marketplace mein hai.

---

## Individual Seller

Individual seller apna item post karta hai, buyers se chat karta hai, aur listing manage karta hai.

### Sell start

- **IMPLEMENTED** — Seller type selection — individual ya store selling choose kar sakte hain.
- **IMPLEMENTED** — Individual listing form — apna item post kar sakte hain.

### Create and edit listing

- **IMPLEMENTED** — Photo upload — item photos add aur crop kar sakte hain.
- **IMPLEMENTED** — Listing video — chhota video add kar sakte hain.
- **IMPLEMENTED** — Title, description, category, condition — listing details bhar sakte hain.
- **IMPLEMENTED** — Price — item ki price set kar sakte hain.
- **IMPLEMENTED** — Location — GPS ya manual location set kar sakte hain.
- **IMPLEMENTED** — Meetup option — public place, seller location, ya buyer location choose kar sakte hain.
- **IMPLEMENTED** — AI listing fill — photo se title, details, category, aur price hint bhar sakte hain.
- **IMPLEMENTED** — Listing details modal — AI se aayi details review karke save kar sakte hain.
- **IMPLEMENTED** — Own duplicate check — apni purani listing se repeat item pakda ja sakta hai.
- **IMPLEMENTED** — Edit listing — posted item baad mein edit ho sakta hai.
- **IMPLEMENTED** — Similar products from photo — apni photo se milte items aur price range dekh sakte hain.

### Schedule and manage

- **IMPLEMENTED** — Schedule listing — individual listing baad ke time par live ho sakti hai.
- **IMPLEMENTED** — My Listings — active, scheduled, pending, hidden, sold, removed items dekh sakte hain.
- **IMPLEMENTED** — Publish now — scheduled listing turant live kar sakte hain.
- **IMPLEMENTED** — Mark sold — item sold mark kar sakte hain.
- **IMPLEMENTED** — Still available — hidden listing ko wapas available bata sakte hain.
- **IMPLEMENTED** — Delete listing — apni listing hata sakte hain.
- **IMPLEMENTED** — Flash deal on own listing — seller limited-time deal chala sakta hai.

### Seller chat and growth

- **IMPLEMENTED** — Chat and call with buyers — individual seller buyers se baat kar sakta hai.
- **IMPLEMENTED** — Boost listing — listing promote kar sakte hain.
- **IMPLEMENTED** — Subscription plans — paid seller plans dekh aur le sakte hain.
- **IMPLEMENTED** — Plan payment history — plan bills aur receipts dekh sakte hain.
- **IMPLEMENTED** — Listing success screen — post ke baad confirmation dikhti hai.

### Individual seller screens

#### Seller Type Selection

- Role: individual seller, store seller
- UI: Individual aur Store cards, current mode, switch rules.
- Flow: user selling mode choose karta hai. Store ke liye aage shop setup hota hai.

#### Individual Post Listing

- Role: individual seller
- UI: photos, video, AI fill, title, description, category, condition, price, location, meetup, schedule, similar products.
- Flow: seller photo leta hai, AI details bharta hai, price set karta hai, post ya schedule karta hai.

#### Edit Listing

- Role: individual seller, store seller
- UI: pehle listing load hoti hai, phir wahi post form edit mode mein.
- Flow: seller My Listings se Edit dabata hai, details badalta hai, save karta hai.

#### My Listings

- Role: individual seller, store seller
- UI: search, filters, list/card view, status tabs, boost, flash deal, stock check, edit, sold, delete.
- Flow: seller apni listings manage karta hai.

#### Listing Success

- Role: individual seller, store seller
- UI: live/review/share confirmation, share buttons, boost with credit.
- Flow: post ke baad seller listing share ya boost karta hai, Home par jata hai.

#### Boost Listing

- Role: individual seller, store seller
- UI: boost length, auto-refresh, eSewa pay, credits hint.
- Flow: seller boost choose karta hai, pay karta hai, listing featured hoti hai.

#### Subscription

- Role: individual seller, store seller
- UI: current plan, plans, post limits, eSewa checkout, bills.
- Flow: seller plan dekhta hai, pay karta hai, approval ka wait karta hai.

#### Payment History

- Role: individual seller, store seller
- UI: total paid, bills, receipts, older bills.
- Flow: seller plan payment history kholta hai.

---

## Store Seller

Store seller shop banata hai, kai items post karta hai, drafts, stock, QR, aur sales report use karta hai.

### Shop setup

- **IMPLEMENTED** — Create shop — store bana sakte hain.
- **IMPLEMENTED** — Edit shop — naam, logo, cover, address, hours, delivery, aur contact edit kar sakte hain.
- **IMPLEMENTED** — Shop verification — business verification submit kar sakte hain.
- **IMPLEMENTED** — Store category — store ki category choose kar sakte hain.

### Store posting

- **IMPLEMENTED** — Multi-listing — store kai items post kar sakta hai.
- **IMPLEMENTED** — Required price — store item bina price ke post nahi hota.
- **IMPLEMENTED** — Price auto-focus — photos ke baad price field turant focus hoti hai.
- **IMPLEMENTED** — Stock — store item ka stock set aur update kar sakte hain.
- **IMPLEMENTED** — SKU — store item par SKU rakh sakte hain.
- **IMPLEMENTED** — Brand — store item par brand likh sakte hain.
- **IMPLEMENTED** — Variants — store item ke variants add kar sakte hain.
- **IMPLEMENTED** — AI listing fill — store photo se form bhar sakte hain.
- **IMPLEMENTED** — Location price range — doosre cities ki price range dekh sakte hain.
- **IMPLEMENTED** — AI suggested price — store form par suggested NPR price dikhti hai.
- **IMPLEMENTED** — Schedule listing — store item baad ke time par live ho sakta hai.

### Drafts

- **IMPLEMENTED** — Draft mode — photos aur price se draft bana sakte hain.
- **IMPLEMENTED** — Offline draft capture — net na ho to drafts phone par save rehte hain.
- **IMPLEMENTED** — Background AI fill — draft ka form baad mein AI se bharta hai, main post screen jaisa title, description, search words, category, condition, price, brand, specs.
- **IMPLEMENTED** — Barcode from draft photos — photo mein barcode ho to product details mil sakti hain.
- **IMPLEMENTED** — Draft list — saare drafts ek screen par dikhte hain.
- **IMPLEMENTED** — Open draft — draft kholkar main post form jaise saare fields edit kar sakte hain, AI ke search words bhi.
- **IMPLEMENTED** — Draft AI refill — ek draft ya saare drafts par AI dubara check karke sirf missing fields bharta hai.
- **IMPLEMENTED** — Schedule from draft — draft par schedule time set kar sakte hain.
- **IMPLEMENTED** — Add photos to imported draft — import ke baad photos laga sakte hain.
- **IMPLEMENTED** — Publish one draft — ek draft publish kar sakte hain.
- **IMPLEMENTED** — Publish all ready drafts — ready drafts ek saath publish kar sakte hain.

### Bulk import

- **IMPLEMENTED** — CSV import — spreadsheet se kai store items draft ban sakte hain.
- **IMPLEMENTED** — Excel import — Excel file se items import ho sakte hain.
- **IMPLEMENTED** — Optional import columns — price, stock, category, description, brand, sku, schedule aa sakte hain.
- **IMPLEMENTED** — Schedule imported drafts — import ke baad sab drafts par ek time lag sakta hai.

### Watermark

- **IMPLEMENTED** — Watermark toggle — store settings mein on/off, default off.
- **IMPLEMENTED** — Watermark position — bottom left, bottom right, top left, top right. Default bottom left.
- **IMPLEMENTED** — Watermark size — small, medium, large. Default small.
- **IMPLEMENTED** — Auto watermark on draft photos — toggle on ho to draft photo par store logo lag jata hai.

### Stock, share, QR

- **IMPLEMENTED** — Low stock alert — stock 5 se kam hone par seller ko alert milta hai.
- **IMPLEMENTED** — Out of stock alert — stock zero hone par alert milta hai.
- **IMPLEMENTED** — Confirm stock — store stock confirm kar sakte hain.
- **IMPLEMENTED** — Store share link — listing ka short link share ho sakta hai.
- **IMPLEMENTED** — Storefront QR — store QR dikha aur download kar sakte hain.
- **IMPLEMENTED** — Storefront banner PDF — counter banner PDF download kar sakte hain.
- **IMPLEMENTED** — WhatsApp status poster — flag `statusPoster` default off. Seller aur agent 1080×1920 poster bana sakte hain: public naam, logo, store QR, aur mukhya items. Phone poster par nahi aata. Share sheet aur gallery save dono hain.
- **IMPLEMENTED** — Check-in QR — store check-in QR dikha sakte hain.
- **IMPLEMENTED** — Check-in stats — store visitors aur check-in counts dekh sakte hain.

### Dashboard and report

- **IMPLEMENTED** — Today dashboard — aaj ke views, calls, chats dikhte hain.
- **IMPLEMENTED** — Hot item — aaj sabse active item dikhta hai.
- **IMPLEMENTED** — Full shop dashboard — sales, views, chats, aur top items dekh sakte hain.
- **IMPLEMENTED** — Sales report screen — month choose karke report dekh sakte hain.
- **IMPLEMENTED** — Monthly totals — sold items, sales amount, views, calls dikhte hain.
- **IMPLEMENTED** — Item breakdown — kaun sa item kitne views aur calls laya, ye dikhta hai.
- **IMPLEMENTED** — Sales report PDF — month report PDF download ho sakti hai.
- **IMPLEMENTED** — Sales report Excel — month report Excel download ho sakti hai.
- **IMPLEMENTED** — Live demand matching — server nearby demand ko store ke active listings se GREEN, YELLOW, ya RED classify karta hai.
- **IMPLEMENTED** — Live Demand board — store dashboard se real-time list. Card par item, category, lagbhag distance, time, aur text label (In stock / Similar item / Not in shop). RED par is hafte kitne logon ne khoja, aur Add this item. GREEN/YELLOW par Yes, come over. Kam live activity par pichhle 7 din ki asli searches Past mark ke saath. Fake data nahi. Store demand alerts mute kar sakta hai.

### Store profile actions

- **IMPLEMENTED** — Shop profile owner actions — Add, Edit, Stats, Report, QR.
- **IMPLEMENTED** — Store translations — store screens English, Hindi, Nepali mein hain.

### Store seller screens

#### Store Category Selection

- Role: store seller
- UI: store categories, search, voice, Continue.
- Flow: naya store seller category choose karta hai, shop details par jata hai.

#### Create Shop

- Role: store seller
- UI: logo, name, category, about, location, phone, hours, PAN/VAT.
- Flow: seller store banata hai, save karta hai.

#### Edit Shop

- Role: store seller
- UI: logo, tagline, details, hours, delivery, social links, watermark toggle/position/size.
- Flow: seller store details aur draft watermark settings save karta hai.

#### Shop Verification

- Role: store seller
- UI: PAN/VAT, document upload, status.
- Flow: seller documents bhejta hai, verified badge ka wait karta hai.

#### Shop Post Listing

- Role: store seller
- UI: photos, draft mode, price, stock, SKU, brand, variants, AI fill, schedule, bulk import, drafts button.
- Flow: seller product post karta hai, draft mode mein photos capture karta hai, ya drafts/import kholta hai.

#### Shop Drafts

- Role: store seller
- UI: draft list, AI status, full listing form, search words, price, photos, schedule, AI refill, publish one, publish all.
- Flow: seller draft kholta hai, main post screen jaise saare fields aur AI search words dekhta aur edit karta hai. AI se koi field miss ho to card refresh ya Check all se dubara fill karta hai, photos add karta hai, schedule set karta hai, publish karta hai.

#### Shop Bulk Import

- Role: store seller
- UI: CSV/Excel picker, column hint, schedule for imported drafts, Open drafts.
- Flow: seller file choose karta hai, rows drafts banti hain, phir drafts par jata hai.

#### Seller Dashboard (Today)

- Role: store seller
- UI: aaj ke views, calls, chats, hot item, Full store stats, Sales report.
- Flow: seller aaj ka hisaab dekhta hai, dashboard ya report kholta hai.

#### Shop Dashboard

- Role: store seller
- UI: period, sales, views, visits, chats, charts, top items, tips, add item, listings, QR.
- Flow: seller store performance dekhta hai aur shortcuts use karta hai.

#### Sales Report

- Role: store seller
- UI: month picker, sold count, amount, views, calls, item breakdown, PDF, Excel.
- Flow: seller month choose karta hai, numbers dekhta hai, file download/share karta hai.

#### Shop Storefront QR

- Role: store seller
- UI: store QR, A4 poster PDF, QR image, share link, WhatsApp status poster jab flag on ho.
- Flow: seller QR download karta hai, counter par lagata hai. Flag on ho to status poster design aur bhasha chun kar share ya gallery mein save karta hai.

#### Shop Check-in QR

- Role: store seller
- UI: check-in QR, stats, recent visitors.
- Flow: seller QR dikhata hai, buyers scan karke check-in karte hain.

---

## Field Agent

Field agent ek normal KinBech user rehta hai. Super Admin us account ko agent banata hai. Agent Profile se Field agent mode on karta hai. Market plan optional hai. Bina plan ke bhi walk-in dukaan jod sakta hai. Doosre agent ka data server par nahi dikhta. Feature flag `field_agents_enabled` band ho to agent APIs ruk jati hain.

- **IMPLEMENTED** — Agent mode switch — agent Profile se Field agent mode aur marketplace ke beech switch kar sakta hai.
- **IMPLEMENTED** — Agent home — aaj ke due visits, draft visits, follow-up, zimmedari, aur category progress dikhti hai.
- **IMPLEMENTED** — Mere targets — assigned aur khali targets dikhte hain. Khali target koi bhi agent utha sakta hai.
- **IMPLEMENTED** — Naya dukaan jodo — bina market plan ke walk-in dukaan ban sakti hai.
- **IMPLEMENTED** — Visit checklist — GPS se visit shuru, 15 steps, photos, interest form, agli visit, submit.
- **IMPLEMENTED** — Offline visit — poori visit (GPS, photos, steps, form) phone par ek draft mein save rehti hai. Naya step tick karne par purana GPS ya photos nahi hatte. Net aane par sync hota hai aur network error par sync hone tak retry hota hai. Agent Home par pending aur failed drafts dikhte hain, jahan se resume ya retry kar sakte hain.
- **IMPLEMENTED** — Item count — 20 active items database se ginte hain, agent se nahi poochha jata. Kam items par dukaan raw rehti hai.
- **IMPLEMENTED** — Meri dukanein — raw, complete, hot, cold, ready, follow-up tags aur A se Z timeline.
- **IMPLEMENTED** — Meri report — din aur hafte ke visit aankde.
- **IMPLEMENTED** — GPS flag — submit par dukaan se lagbhag 200 meter door ho to flag lagta hai, visit block nahi hoti.
- **IMPLEMENTED** — onboardedBy — pehli onboard visit ke baad ye field nahi badalti. Dobara visit alag visit ginti hai.
- **IMPLEMENTED** — Visit se chat aur call — agent visit screen se dukandar ke KinBech account par in-app chat ya call kar sakta hai. WhatsApp zaroori nahi.
- **IMPLEMENTED** — Adhuri visit reminder — visit draft reh jaye to agle Nepal din agent ko notification jati hai.
- **IMPLEMENTED** — Training modules — naya agent pehle chhota test deta hai. Pass hone ke baad hi visit flow khulta hai.
- **IMPLEMENTED** — Visit streak — agent home par daily streak dikhti hai. Lagatar 5 din visit submit ho to extra incentive flag aur bonus points milte hain.
- **IMPLEMENTED** — Flagged photo feedback — Super Admin photo flag kare to agent home aur visit par note dikhta hai.
- **IMPLEMENTED** — Rate list photo — flag `rateListEnabled` default off. Dukaan link hone ke baad agent rate list ki photo se store drafts banata hai. Shaky line par check tag lagta hai, rate andaza se nahi bharta. Live listing agent ke account se nahi banti.

#### Agent Home

- Role: field agent
- UI: aaj ke counts, duty, drafts, due visits, streak, month rank, flagged photos, training banner, marketplace switch, Scan account QR, About section with Play Store review.
- Flow: agent aaj ka kaam dekhta hai, draft visit kholta hai. Training pass na ho to visit nahi khulti, pehle training screen aati hai. Onboarding ke dauran Scan account QR se dukandar ke phone ka QR scan karke uska account is phone par add aur switch kar sakta hai. Agent mode on hone par bhi Accounts, Account QR, Scan account QR, aur Training khule rehte hain.

#### Training

- Role: field agent
- UI: 5 chhote sawal, score, pass ya retry.
- Flow: naya agent test deta hai. 4 sahi jawab par training pass hoti hai aur visit flow khul jata hai. Fail par dubara de sakta hai.

#### Visit

- Role: field agent
- UI: progress bar, checklist (self-test step mein seller account se review aur rating dene ka nirdesh), photos, interest, next visit date, Scan account QR, Chat, Call, Rate list photo jab flag on ho, WhatsApp status poster jab flag on ho.
- Flow: agent GPS se visit shuru karta hai, steps bharta hai, submit karta hai. Visit screen se Scan account QR khul sakta hai. Dukandar ka KinBech account mil jaye to Chat aur Call se seedha baat ho sakti hai. Account na ho to app batati hai. Rate list flag on ho aur shop link ho to photo AI se drafts banti hain. Agent shopkeeper account par switch karke Shop Drafts mein check karta hai, item photo jodta hai, aur Publish all ready drafts se live karta hai. Net na ho to rate list photo phone par rehti hai. Status poster flag on ho aur shop link ho to agent usi dukaan ka public poster bana sakta hai.

---

## AI

AI listing fill, search, voice, price, aur photo safety mein madad karta hai.

- **IMPLEMENTED** — AI listing fill — photo dekhkar title, description, category, condition, brand, aur price hint banata hai.
- **IMPLEMENTED** — AI draft fill — store draft photos se form background mein bharta hai.
- **IMPLEMENTED** — Rate list read — field agent ki rate list photo se naam aur likha hua rate nikalta hai. Andaza wala rate nahi bharta. AI usage admin request log mein `rate-list` dikhta hai.
- **IMPLEMENTED** — Barcode product read — draft photo ke barcode se product naam aur details mil sakti hain.
- **IMPLEMENTED** — AI price suggestion — similar items aur AI se NPR price suggest hoti hai.
- **IMPLEMENTED** — Used-item price hint — individual seller ke used item ke liye price hint milti hai.
- **IMPLEMENTED** — Image search — buyer photo upload karke matching listings dhoondh sakta hai.
- **IMPLEMENTED** — Similar products — photo se milte products aur price range dikhti hai.
- **IMPLEMENTED** — Voice search — bolkar search query ban sakti hai.
- **IMPLEMENTED** — Voice sell — bolkar listing details bharne mein madad milti hai.
- **IMPLEMENTED** — Search understanding — typed search ko samajhkar better results milte hain.
- **IMPLEMENTED** — Personalized ranking — user ki interest ke hisaab se listings upar aa sakti hain.
- **IMPLEMENTED** — Related listings — item ke related products dikhte hain.
- **IMPLEMENTED** — Photo safety check — unsafe listing photo rok sakti hai.
- **IMPLEMENTED** — Copied photo check — doosri listing jaisi photo pakdi ja sakti hai.
- **IMPLEMENTED** — Price review — similar items se bahut alag price review mein ja sakti hai.
- **IMPLEMENTED** — Admin AI models — admin AI models aur accounts manage kar sakta hai.

---

## Website

Public website listings, shops, safety, aur download pages dikhati hai. Admin panel Super Admin section mein hai.

### Website features

- **IMPLEMENTED** — Landing page — KinBech intro dikhta hai.
- **IMPLEMENTED** — Brand icon — website, favicon, download page, aur link preview par wahi naya KinBech mark dikhta hai.
- **IMPLEMENTED** — Explore page — website par listings browse ho sakti hain. Sellers server se page-by-page load hote hain.
- **IMPLEMENTED** — Map page — website par map dikhta hai.
- **IMPLEMENTED** — Listing detail page — website par item khul sakta hai.
- **IMPLEMENTED** — Share link page — short store link se listing khulti hai.
- **IMPLEMENTED** — Link preview — WhatsApp jaise apps mein listing preview dikhta hai.
- **IMPLEMENTED** — Seller page — website par seller profile khulti hai.
- **IMPLEMENTED** — Shop page — website par store profile khulti hai.
- **IMPLEMENTED** — Categories, features, how it works, sellers, safety, FAQ — public info pages hain.
- **IMPLEMENTED** — Meetup spot page — meetup place ka page khulta hai.
- **IMPLEMENTED** — Download page — app download page hai.
- **IMPLEMENTED** — Legal pages — terms aur policy pages hain.
- **IMPLEMENTED** — Referral page — invite link khulta hai.
- **IMPLEMENTED** — Human check page — security check page hai.
- **IMPLEMENTED** — Security policy page — security issue report karne ka page hai.

### Website public pages

#### Landing (`/`)

- Role: website
- UI: hero, stats, story, seller band, download band, footer.
- Flow: visitor KinBech padhta hai, explore ya download par jata hai.

#### Explore (`/explore`)

- Role: website
- UI: search, categories, filters, listing cards, sellers/stores.
- Flow: visitor listings browse karta hai, item kholta hai.

#### Map (`/map`)

- Role: website
- UI: nearby map, radius, listing markers.
- Flow: visitor map par item tap karta hai.

#### Listing Detail (`/listing/:id`)

- Role: website
- UI: gallery, price, variants, seller, about, how to buy, related, app chat CTA.
- Flow: visitor item padhta hai, app download karke chat karta hai.

#### Share Link (`/s/:code`)

- Role: website
- UI: opening spinner, ya link unavailable message.
- Flow: short link listing detail par le jata hai.

#### Seller Profile (`/seller/:id`)

- Role: website
- UI: seller naam, about, listings.
- Flow: visitor seller ke items dekhta hai.

#### Shop Profile (`/shop/:id`)

- Role: website
- UI: store naam, hours, about, listings. Same page seller profile jaisa.
- Flow: visitor store ke items dekhta hai.

#### Check-in link (`/checkin/:id`)

- Role: website
- UI: store profile page.
- Flow: check-in link store page kholta hai.

#### Categories (`/categories`)

- Role: website
- UI: product aur shop categories.
- Flow: visitor category tap karke explore karta hai.

#### Features (`/features`)

- Role: website
- UI: KinBech features aur local vs shipping compare.
- Flow: visitor features padhta hai.

#### How It Works (`/how-it-works`)

- Role: website
- UI: download se deal tak steps, inspect, pay, review.
- Flow: visitor process padhta hai.

#### Sellers (`/sellers`)

- Role: website
- UI: individual aur shop selling explain.
- Flow: visitor selling options padhta hai.

#### Safety (`/safety`)

- Role: website
- UI: safety tips aur red flags.
- Flow: visitor safe deal rules padhta hai.

#### Meetup Spot (`/meet/:id`)

- Role: website
- UI: spot naam, area, map, flagged warning.
- Flow: visitor meetup place dekhta hai.

#### FAQ (`/faq`)

- Role: website
- UI: common questions, support contact.
- Flow: visitor sawal padhta hai.

#### Download (`/download`)

- Role: website
- UI: app download, app features.
- Flow: visitor app install karta hai.

#### Legal Hub (`/legal`)

- Role: website
- UI: policy document list.
- Flow: visitor document kholta hai.

#### Legal Document (`/legal/:docId`)

- Role: website
- UI: poora policy document.
- Flow: visitor policy padhta hai.

#### Human Check (`/human-check`)

- Role: website
- UI: human verification challenge.
- Flow: app se aaya user check complete karta hai, wapas app ja sakta hai.

#### Security Policy (`/security`)

- Role: website
- UI: security issue report rules.
- Flow: visitor private security report ka tareeka padhta hai.

#### Referral (`/ref/:code`)

- Role: website
- UI: inviter, invite code, copy, download.
- Flow: friend code copy karta hai aur app join karta hai.

---

## Super Admin

Super Admin website admin panel ke saare pages khol sakta hai. Isme do kaam sirf Super Admin ke hain: doosre admins manage karna, aur custom push notifications bhejna. Mobile admin in-app ka chhota panel hai.

### Admin feature summary

### Website admin

- **IMPLEMENTED** — Admin login — staff admin panel mein login kar sakte hain.
- **IMPLEMENTED** — Admin dashboard — platform numbers dikhte hain.
- **IMPLEMENTED** — Listing moderation — listings review, approve, hold, remove ho sakti hain.
- **IMPLEMENTED** — Pending review — review wali listings alag dikhti hain.
- **IMPLEMENTED** — User management — users dekh, suspend, aur manage kar sakte hain.
- **IMPLEMENTED** — Shop management — shops dekh aur status change kar sakte hain.
- **IMPLEMENTED** — Shop verification — store verification approve ya reject ho sakti hai.
- **IMPLEMENTED** — Reviews moderation — reviews manage ho sakti hain.
- **IMPLEMENTED** — Reports — user reports handle ho sakti hain.
- **IMPLEMENTED** — Payments and subscriptions — payments aur plans manage ho sakte hain.
- **IMPLEMENTED** — Support and contact center — tickets aur user contact handle ho sakte hain.
- **IMPLEMENTED** — Notifications and push — admin notification bhej sakta hai.
- **IMPLEMENTED** — Categories — categories manage ho sakti hain.
- **IMPLEMENTED** — Restricted keywords — blocked words manage ho sakte hain.
- **IMPLEMENTED** — AI models — AI setup manage ho sakta hai.
- **IMPLEMENTED** — Trust settings — listing trust rules manage ho sakti hain.
- **IMPLEMENTED** — Scam monitor and fraud signals — suspicious activity dekh sakte hain.
- **IMPLEMENTED** — Security and live activity — live users aur security dekh sakte hain.
- **IMPLEMENTED** — Error log — app errors dekh sakte hain.
- **IMPLEMENTED** — Test accounts — tester accounts manage ho sakte hain.
- **IMPLEMENTED** — Field agents — Super Admin agent banata, band karta, market plan, assignment, matrix, onboarded shops, follow-up, visit proof, daily route map, performance dashboard, monthly ranking, photo review, geo-fence alerts, training progress, rate list photo flag, aur CSV export dekhta hai. Admin aur moderator report dekh sakte hain.
- **IMPLEMENTED** — Check-in rewards, leaderboard, meetup spots, call accounts — ye admin se manage hote hain.
- **IMPLEMENTED** — Platform settings — admin settings change kar sakta hai.
- **IMPLEMENTED** — WhatsApp status poster settings — Super Admin poster flag aur poster par kitne items dikhen, ye Settings se badalta hai. Default off, 3 items.
- **IMPLEMENTED** — Live demand settings — Super Admin Settings se live demand flag, radius, notify count, cooldown, aur daily limit badal sakta hai. Default off.
- **IMPLEMENTED** — Push rules settings — Super Admin Settings se `pushRules` flag on ya off kar sakta hai. Default off. Flag off rehne par purana push behaviour same rehta hai.
- **IMPLEMENTED** — Admin activity log — admin panel ke changes, time, aur IP dekh sakte hain.
- **IMPLEMENTED** — Two-step verification — admin apni security set kar sakta hai.
- **IMPLEMENTED** — Change password — pehli login ya reset ke baad naya password set hota hai.

### Mobile admin

- **IMPLEMENTED** — In-app admin tabs — dashboard, reports, listings, users, more.
- **IMPLEMENTED** — In-app admin screens — shops, reviews, payments, support, user detail, testers, scam, live, field agents.
- **IMPLEMENTED** — Switch to seller account — linked seller account par switch kar sakte hain.

### Approval

- **IMPLEMENTED** — Listing approval — admin held listing ko approve karke buyers ke liye live kar sakta hai.
- **IMPLEMENTED** — Scheduled store approval — scheduled store listing approval ke baad apne time par live hoti hai.
- **IMPLEMENTED** — Review notification — seller ko approve ya reject ka notice milta hai.

### Super Admin page index

| Page | Where | What Super Admin can do |
|---|---|---|
| Admin Login | `/admin/login` | Email, password, aur two-step code se panel mein aana |
| Change Password | first login | Temporary password ke baad naya password set karna |
| Dashboard | `/admin/dashboard` | Platform numbers, alerts, charts, recent activity dekhna |
| Live Activity | `/admin/live-activity` | Abhi app use karne walon aur live events dekhna |
| Pending Review | `/admin/pending-review` | Held listing approve ya reject karna |
| All Listings | `/admin/listings` | Saari listings dhoondhna, approve, reject, remove |
| Categories | `/admin/categories` | Product aur shop categories add, edit, hide, fix |
| Banned Words | `/admin/restricted-keywords` | Blocked words add, import, test, delete |
| Reports | `/admin/reports` | User reports dismiss, review, resolve |
| Scam Chats | `/admin/scam-monitor` | Flagged chat par warn, chat lock, strike |
| Reviews | `/admin/reviews` | Flagged review keep ya remove |
| Seller Trust | `/admin/trust` | Trust score, auto-hide, stock, linked accounts, rules |
| Fraud Signals | `/admin/fraud-signals` | Ban evasion, OTP floods, shared phones dekhna |
| Safe Meetup Spots | `/admin/meetup-spots` | Spots add, verify, flag, feedback dekhna |
| Support Inbox | `/admin/support` | Tickets reply, resolve, deletion cancel |
| Contact a User | `/admin/contact-center` | User ko message, notification, ya call |
| Announcements | `/admin/notifications` | In-app announcement draft ya send |
| Push Notifications | `/admin/push-notifications` | Custom push bhejna aur history dekhna |
| Shop Verification | `/admin/shop-verification` | Documents check karke badge dena ya hataana |
| All Shops | `/admin/shops` | Shop dekhna, approve, reject, suspend |
| Field Agents | `/admin/field-agents` | Agent banana, band karna, market plan, assignment, visits, GPS, photos, follow-up, CSV, daily route, performance, ranking, photo review, geo-fence, training |
| Users and Sellers | `/admin/users` | Users dhoondhna, suspend, reinstate |
| User Detail | `/admin/users/:userId` | Ek user ka poora record aur actions |
| Test Accounts | `/admin/testers` | Tester banana, wapas public karna, delete |
| Plans and Payments | `/admin/subscriptions` | Plan payment approve, plans aur payment details |
| Check-in Rewards | `/admin/check-in-rewards` | Reward rules aur check-in stats |
| Leaderboard and Badges | `/admin/leaderboard` | Monthly ranks, rewards, badge rules |
| Settings and Roles | `/admin/settings` | Platform rules, post limits, admin accounts |
| AI Accounts | `/admin/ai-models` | AI accounts, models, limits, request log |
| Call Accounts | `/admin/voice-calls` | Call accounts, minutes, auto switch |
| Error Log | `/admin/error-log` | App aur server errors dekhna aur status badalna |
| Admin Activity | `/admin/activity` | Kaun sa admin kya change kiya, time aur IP |
| My Security | `/admin/account-security` | Apni two-step verification aur devices |

### Website admin pages

Har page ke liye naam, Super Admin ko kya dikhta hai, aur kya action milta hai.

#### Admin Login (`/admin/login`)

- Role: Super Admin, admin
- Shows: email, password, two-step code jab on ho, forgot-password note.
- **IMPLEMENTED** — Admin Login — Super Admin email aur password se panel khol sakta hai, aur two-step code maange to authenticator ya backup code daal sakta hai.

#### Change Password

- Role: Super Admin, admin
- Shows: current ya temporary password, naya password, password rules.
- **IMPLEMENTED** — Change Password — pehli login ya reset ke baad Super Admin naya password set karta hai, phir panel use karta hai.

#### Two-step setup

- Role: Super Admin, admin
- Shows: two-step verification setup screen, jab account par ye abhi on nahi hai.
- **IMPLEMENTED** — Two-step setup — Super Admin panel kholne se pehle authenticator set karta hai aur backup codes save karta hai.

#### Dashboard (`/admin/dashboard`)

- Role: Super Admin, admin
- Shows: aaj ke active users, sign-ups, transactions, new listings, total users, active listings, pending reports, shops waiting verify, anomaly alerts, 7-day charts, weekly listings, recent activity.
- **IMPLEMENTED** — Dashboard — Super Admin platform overview dekh sakta hai, numbers refresh kar sakta hai, aur open alert acknowledge kar sakta hai.

#### Live Activity (`/admin/live-activity`)

- Role: Super Admin, admin
- Shows: online now, open alerts, live event feed — signups, listings, shops, reports, reviews, tickets, errors, alerts.
- **IMPLEMENTED** — Live Activity — Super Admin live feed pause, resume, filter, aur refresh kar sakta hai, aur event se related page khol sakta hai.

#### Pending Review (`/admin/pending-review`)

- Role: Super Admin, admin
- Shows: held listings, hold reason, matched banned words, seller ko dikhne wala reject reason.
- **IMPLEMENTED** — Pending Review — Super Admin held listing check karke approve kar sakta hai, ya reason dekar reject kar sakta hai. Seller ko notice jata hai.

#### All Listings (`/admin/listings`)

- Role: Super Admin, admin
- Shows: saari listings, search, filters — all, reported, pending review, sold, removed. Photos, status, hold reason.
- **IMPLEMENTED** — All Listings — Super Admin listing approve, reject, ya remove kar sakta hai, aur reject/remove par reason de sakta hai.

#### Categories (`/admin/categories`)

- Role: Super Admin, admin
- Shows: product categories aur shop categories, naam, icon, image, visibility, pre-approval switch, category fix result.
- **IMPLEMENTED** — Categories — Super Admin category add, edit, hide, ya delete kar sakta hai, category ko pre-approval par rakh sakta hai, aur galat category wali listings ko abhi fix chala sakta hai.

#### Banned Words (`/admin/restricted-keywords`)

- Role: Super Admin, admin
- Shows: blocked words, match mode, hold ya hard block, active status, CSV template.
- **IMPLEMENTED** — Banned Words — Super Admin word add, edit, on/off, delete, CSV import, aur sample text par test kar sakta hai.

#### Reports (`/admin/reports`)

- Role: Super Admin, admin
- Shows: user reports, reason, status — pending, under review, resolved, dismissed. Listing, reporter, reported user.
- **IMPLEMENTED** — Reports — Super Admin report dekh sakta hai, dismiss kar sakta hai, action le sakta hai, ya resolve kar sakta hai.

#### Scam Chats (`/admin/scam-monitor`)

- Role: Super Admin, admin
- Shows: flagged chat messages, sender, open/dismissed/actioned filters, repeat senders.
- **IMPLEMENTED** — Scam Chats — Super Admin false alarm mark kar sakta hai, ya sender ko warn, chat lock, ya strike de sakta hai.

#### Reviews (`/admin/reviews`)

- Role: Super Admin, admin
- Shows: buyer reviews, stars, pending approval flags, search.
- **IMPLEMENTED** — Reviews — Super Admin flagged review keep karke publish kar sakta hai, ya remove kar sakta hai.

#### Seller Trust (`/admin/trust`)

- Role: Super Admin, admin
- Shows: seller scores aur tiers, auto-hide report, store stock view, linked accounts, trust rules.
- **IMPLEMENTED** — Seller Trust — Super Admin score override, strike, recompute, auto-hide history, aur trust settings dekh ya badal sakta hai.

#### Fraud Signals (`/admin/fraud-signals`)

- Role: Super Admin, admin
- Shows: suspended users coming back, blocked sign-in attempts, several accounts on one phone, OTP floods per phone aur per network.
- **IMPLEMENTED** — Fraud Signals — Super Admin suspicious account signals dekh sakta hai aur user detail khol sakta hai.

#### Safe Meetup Spots (`/admin/meetup-spots`)

- Role: Super Admin, admin
- Shows: map, spot list, safety score, votes, flagged, needs review, pin status, user feedback.
- **IMPLEMENTED** — Safe Meetup Spots — Super Admin spot add, edit, move pin, verify pin, flag, unflag, review, feedback dekh, ya delete kar sakta hai. Built-in spots bhi add ho sakte hain.

#### Support Inbox (`/admin/support`)

- Role: Super Admin, admin
- Shows: open aur resolved tickets, user message, reply, account deletion requests with days left.
- **IMPLEMENTED** — Support Inbox — Super Admin ticket ka reply bhej sakta hai, resolve kar sakta hai, aur deletion request cancel karke account rakh sakta hai.

#### Contact a User (`/admin/contact-center`)

- Role: Super Admin, admin
- Shows: user search, contact feed, recent calls, user profile, push ready status.
- **IMPLEMENTED** — Contact a User — Super Admin user ko support message bhej sakta hai, notification bhej sakta hai, aur in-app call kar sakta hai.

#### Announcements (`/admin/notifications`)

- Role: Super Admin, admin
- Shows: drafts, recently sent announcements, audience, city, push ya in-app banner.
- **IMPLEMENTED** — Announcements — Super Admin announcement likh, draft save, edit, delete, ya bhej sakta hai.

#### Push Notifications (`/admin/push-notifications`)

- Role: Super Admin
- Shows: audience counts, title, body, optional picture, notification type, send history, interest alert stats aur rules, push-rule sent/opened/muted counts.
- **IMPLEMENTED** — Push Notifications — Super Admin ek user, sab users, buyers, sellers, ya shops ko custom push bhej sakta hai, pehle bheje push dekh sakta hai, automatic new-listing interest alerts ke rules set kar sakta hai, aur push rules flag on/off kar sakta hai. Flag default off hai.

#### Shop Verification (`/admin/shop-verification`)

- Role: Super Admin, admin
- Shows: pending, rejected, verified shops, documents, checklist — name matches, PAN/VAT valid, document clear.
- **IMPLEMENTED** — Shop Verification — Super Admin review save, approve, reject, ya verified badge revoke kar sakta hai.

#### All Shops (`/admin/shops`)

- Role: Super Admin, admin
- Shows: shop list, search, pending/verified/suspended filters, shop details, masked PAN/VAT.
- **IMPLEMENTED** — All Shops — Super Admin shop dekh sakta hai, pending shop approve ya reject kar sakta hai, verified shop suspend kar sakta hai, aur zarurat par tax IDs reveal kar sakta hai.

#### Users and Sellers (`/admin/users`)

- Role: Super Admin, admin
- Shows: buyers, individual sellers, shops. Search, quick filters, advanced filters — suspended, strikes, chat locked, paid plan, testers, activity.
- **IMPLEMENTED** — Users and Sellers — Super Admin user dhoondh sakta hai, detail khol sakta hai, suspend kar sakta hai, ya reinstate kar sakta hai.

#### User Detail (`/admin/users/:userId`)

- Role: Super Admin, admin
- Shows: profile, listings, reports, shops, strikes, devices, tickets, admin history, linked accounts, plan payments, post limit.
- **IMPLEMENTED** — User Detail — Super Admin suspend, reinstate, chat lock, chat lock hataana, strike, force logout, featured credits, aur daily post limit set kar sakta hai.

#### Test Accounts (`/admin/testers`)

- Role: Super Admin, admin
- Shows: current testers, sellers ko tester banane ki list, search.
- **IMPLEMENTED** — Test Accounts — Super Admin account ko tester bana sakta hai, Return to public se pehle wala data wapas la sakta hai, ya tester aur uska test data delete kar sakta hai.

#### Plans and Payments (`/admin/subscriptions`)

- Role: Super Admin, admin
- Shows: waiting plan aur boost payments, plans, revenue, payment IDs, eSewa settings, plans screen text.
- **IMPLEMENTED** — Plans and Payments — Super Admin payment approve ya reject kar sakta hai, plan add/edit/delete kar sakta hai, payout details save kar sakta hai, aur eSewa on/off aur test connection chala sakta hai.

#### Check-in Rewards (`/admin/check-in-rewards`)

- Role: Super Admin, admin
- Shows: reward on/off, wallet credit ya boost credit, weekly limit, radius, daily cap, month stats, top shops, recent check-ins.
- **IMPLEMENTED** — Check-in Rewards — Super Admin check-in reward rules save kar sakta hai aur saare shops ke check-in numbers dekh sakta hai.

#### Leaderboard and Badges (`/admin/leaderboard`)

- Role: Super Admin, admin
- Shows: monthly top sellers aur buyers, reward rules, badge thresholds, previous month close status.
- **IMPLEMENTED** — Leaderboard and Badges — Super Admin challenge rules save, badges on/off aur threshold, badge recheck, aur pichhla month close kar sakta hai.

#### Settings and Roles (`/admin/settings`)

- Role: Super Admin, admin. Admin accounts manage karna sirf Super Admin.
- Shows: admin list aur roles, daily post limits, referral rewards, boost prices, listing expiry, minimum price, currency, support email, role access, live demand, status poster, push rules.
- **IMPLEMENTED** — Settings and Roles — Super Admin platform rules save kar sakta hai. Super Admin naya admin bana sakta hai, role badal sakta hai, two-step reset kar sakta hai, aur admin access hata sakta hai.

#### AI Accounts (`/admin/ai-models`)

- Role: Super Admin, admin
- Shows: AI accounts, usage, models, limits, request log, photo check benchmark.
- **IMPLEMENTED** — AI Accounts — Super Admin AI account add, key replace, on/off, order, test, limit clear, model test, aur request history dekh sakta hai.

#### Call Accounts (`/admin/voice-calls`)

- Role: Super Admin, admin
- Shows: call provider accounts, monthly minutes, in-use status, auto switch.
- **IMPLEMENTED** — Call Accounts — Super Admin call account add, keys replace, limit clear, minutes reset, aur auto switch on/off kar sakta hai.

#### Error Log (`/admin/error-log`)

- Role: Super Admin, admin
- Shows: crashes aur server failures, user, route, status, source, notes.
- **IMPLEMENTED** — Error Log — Super Admin error search aur filter kar sakta hai, acknowledge, resolve, ignore, ya reopen kar sakta hai, aur note likh sakta hai.

#### Admin Activity (`/admin/activity`)

- Role: Super Admin, admin
- Shows: admin actions, target, time, IP. Search, area filter, date range.
- **IMPLEMENTED** — Admin Activity — Super Admin dekh sakta hai kaun sa admin panel mein kya change kiya.

#### My Security (`/admin/account-security`)

- Role: Super Admin, admin
- Shows: two-step verification status, backup codes, signed-in devices.
- **IMPLEMENTED** — My Security — Super Admin apni two-step verification on/off kar sakta hai, backup codes naye bana sakta hai, aur kisi device ko sign out kar sakta hai.

### Mobile admin screens

#### Admin Tabs

- Role: Super Admin, admin
- UI: Dashboard, Reports, Listings, Users, More.
- Flow: admin login ke baad ye tabs dikhte hain.
- **IMPLEMENTED** — Admin Tabs — Super Admin phone par in-app admin panel ke main tabs use kar sakta hai.

#### Admin Dashboard

- Role: Super Admin, admin
- UI: live count, queues, listing states, trends.
- Flow: admin aaj ka kaam dekhta hai aur queue kholta hai.
- **IMPLEMENTED** — Admin Dashboard — Super Admin aaj ke numbers aur waiting kaam dekh sakta hai, aur live users screen khol sakta hai.

#### Admin Reports

- Role: Super Admin, admin
- UI: pending reports, search, review/resolve actions.
- Flow: admin report padhta hai aur action leta hai.
- **IMPLEMENTED** — Admin Reports — Super Admin phone par report resolve ya dismiss kar sakta hai.

#### Admin Listings

- Role: Super Admin, admin
- UI: pending/status filters, search, listing cards, approve/reject.
- Flow: admin listing check karke approve ya reject karta hai.
- **IMPLEMENTED** — Admin Listings — Super Admin phone par listing approve, reject, hold, ya remove kar sakta hai.

#### Admin Users

- Role: Super Admin, admin
- UI: user list, type/status filters, search.
- Flow: admin user tap karta hai, detail khulti hai.
- **IMPLEMENTED** — Admin Users — Super Admin phone par user dhoondh sakta hai, suspend ya reinstate kar sakta hai, aur detail khol sakta hai.

#### Admin More

- Role: Super Admin, admin
- UI: profile, Live, Scam, Testers, Shops, Payments, Support, Reviews, switch to seller, About section with Play Store review, logout.
- Flow: admin extra screens kholta hai.
- **IMPLEMENTED** — Admin More — Super Admin extra admin screens khol sakta hai, linked seller account par switch kar sakta hai, aur logout kar sakta hai.

#### Admin Live

- Role: Super Admin, admin
- UI: kaun app mein hai, filters, screen activity.
- Flow: admin live users dekhta hai.
- **IMPLEMENTED** — Admin Live — Super Admin phone par dekh sakta hai kaun abhi app mein hai aur kya kar raha hai.

#### Admin Scam

- Role: Super Admin, admin
- UI: scam flags, open/actioned filters.
- Flow: admin flagged chat dekhta hai aur action leta hai.
- **IMPLEMENTED** — Admin Scam — Super Admin phone par flagged chat ko warn, restrict, strike, dismiss, ya reopen kar sakta hai.

#### Admin Testers

- Role: Super Admin, admin
- UI: current testers, sellers list, make/exit tester.
- Flow: admin tester account on/off karta hai.
- **IMPLEMENTED** — Admin Testers — Super Admin phone par tester bana, wapas public kar, ya delete kar sakta hai.

#### Admin Shops

- Role: Super Admin, admin
- UI: shops list, verified/unverified filters, verify actions.
- Flow: admin shop dekhta hai aur status badalta hai.
- **IMPLEMENTED** — Admin Shops — Super Admin phone par shop verify, suspend, ya reactivate kar sakta hai.

#### Admin Payments

- Role: Super Admin, admin
- UI: plan payment requests, revenue, approve/reject.
- Flow: admin payment check karke plan activate karta hai.
- **IMPLEMENTED** — Admin Payments — Super Admin phone par plan payment approve ya reject kar sakta hai.

#### Admin Support

- Role: Super Admin, admin
- UI: open tickets, reply.
- Flow: admin user ticket ka jawab deta hai.
- **IMPLEMENTED** — Admin Support — Super Admin phone par ticket ka reply bhejkar resolve kar sakta hai.

#### Admin Reviews

- Role: Super Admin, admin
- UI: pending reviews, approve/hide.
- Flow: admin review approve ya hide karta hai.
- **IMPLEMENTED** — Admin Reviews — Super Admin phone par review approve ya hide kar sakta hai.

#### Admin User Detail

- Role: Super Admin, admin
- UI: user info, listings, reports, chats, suspend/reinstate, tester actions.
- Flow: admin ek user ka poora hisaab dekhta hai aur action leta hai.
- **IMPLEMENTED** — Admin User Detail — Super Admin phone par user suspend, chat lock, strike, aur tester actions le sakta hai.

#### Field Agents (`/admin/field-agents`)

- Role: Super Admin; admin aur moderator report dekh sakte hain
- Shows: agents, aaj/hafte ke visits, market plan, coverage, matrix, onboarded shops, follow-up, visit steps, photos, GPS, timeline, daily route map, performance, ranking, photo review, geo-fence alerts, training.
- **IMPLEMENTED** — Field Agents — Super Admin agent bana sakta hai, kaam assign kar sakta hai, aur har visit ka proof dekh sakta hai.
- **IMPLEMENTED** — Route — Super Admin ek agent ke assigned targets map par dekhta hai. Pins nearest-stop order mein judte hain.
- **IMPLEMENTED** — Performance — har agent ke visits, completion rate, aur average visit time dikhte hain.
- **IMPLEMENTED** — Ranking — mahine ka leaderboard aur top performer badge Field Agents page aur Super Admin dashboard par dikhta hai.
- **IMPLEMENTED** — Photo review — Super Admin random visit photo approve ya flag karta hai. Queue pending photos dikhati hai.
- **IMPLEMENTED** — Geo-fence alerts — agent assigned area se bahar visit shuru kare to Super Admin ko turant notification aur stored alert milta hai.
- **IMPLEMENTED** — Training progress — admin har agent ka training pass, score, aur attempts dekh sakta hai.
- **IMPLEMENTED** — Rate list photos — Super Admin Field Agents page se ye flag on/off karta hai. Default off hai.

#### Admin Field Agents (mobile)

- Role: Super Admin, admin, moderator
- UI: agent list, on/off, ranking, photo review, geo-fence alerts, market plan, daily route order, performance, onboarded shops, follow-up, visit steps aur photos, streak aur training.
- Flow: admin phone par agent report kholta hai aur visit proof dekhta hai. Route tab assigned stops ka order dikhata hai aur Maps khol sakta hai. Dashboard par top ranking aur open geo-fence alerts dikhte hain.
- **IMPLEMENTED** — Admin Field Agents — Super Admin phone par agents aur unki visits dekh sakta hai.
- **IMPLEMENTED** — Mobile route aur performance — Super Admin phone par daily stop order aur visits, completion, average time dekh sakta hai.
- **IMPLEMENTED** — Mobile ranking, photo review, alerts — Super Admin phone par leaderboard, random photo approve/flag, aur geo-fence alerts dekh sakta hai.

---

## Backend

Backend account, listing, chat, shop, AI, moderation, aur admin kaam chalata hai.

- **IMPLEMENTED** — Account API — login, profile, wallet, addresses, referral, support.
- **IMPLEMENTED** — Deal history — purchases aur wallet sirf `deal.state = completed` wale deal records padhte hain. Deal complete hone par `deal.amount` save hota hai.
- **IMPLEMENTED** — Account link QR API — signed-in user one-time QR banata hai, doosra signed-in phone scan karke us account ka naya device session leta hai. Session list aur device revoke pehle se `/auth/sessions` par hai.
- **IMPLEMENTED** — Listing API — browse, search, create, edit, delete, views, stock, schedule.
- **IMPLEMENTED** — Geospatial listing search — har listing ka `geo` point 2dsphere index mein hai. Distance sort aur radius filter database mein chalte hain. Purani listings ka point server start par aur har 30 minute mein bhar diya jata hai.
- **IMPLEMENTED** — Demand event API — `POST /listings/demand` submitted search save karta hai jab `liveDemand` on ho. `/listings/search` demand nahi banata. Same buyer aur query 24 ghante mein ek event. Location lagbhag 1 km par round hoti hai.
- **IMPLEMENTED** — Demand matching — naya demand event radius ke andar active shops ko GREEN, YELLOW, ya RED match karta hai. Shop aur listing coordinates, haversine distance, aur listing stock use hote hain. Buyer ko match list nahi milti.
- **IMPLEMENTED** — Demand notify aur board API — 3 nearest GREEN stores ko push aur in-app alert. Shop owner Socket.IO room `shop:<id>` live card bhejta hai. `GET /shops/mine/demand` store board, mute, aur come-over reply. Store payload mein buyer identity nahi.
- **IMPLEMENTED** — Chat API — messages, offers, meetup, calls.
- **IMPLEMENTED** — Shop API — shop profile, analytics, sales report, storefront QR, WhatsApp status poster.
- **IMPLEMENTED** — Wishlist, notifications, reports, reviews APIs.
- **IMPLEMENTED** — Duplicate review rok — `POST /reviews` ek reviewer ka wahi review text dobara save nahi karta. `POST /reviews/app` app review ka text aur 1–5 rating `app_reviews` mein save karta hai. Dono jagah user aur review text par unique index hai.
- **IMPLEMENTED** — Media upload API — photos aur video upload.
- **IMPLEMENTED** — AI API — listing suggest, image search, voice search, voice sell.
- **IMPLEMENTED** — Map, categories, sellers APIs. `/sellers` aur `/sellers/search` paginated hain (`page`, `limit`, `hasMore`, `order`, `radius`). Featured, popular, aur nearby rails sirf limited candidates load karti hain. Listing counts database mein aggregate hote hain.
- **IMPLEMENTED** — Group buy, flash deal, check-in, leaderboard, meetup spot APIs.
- **IMPLEMENTED** — Subscription and boost API.
- **IMPLEMENTED** — Share preview API — public listing preview.
- **IMPLEMENTED** — Scheduled listings go live — scheduled item apne time par buyers ko dikhne lagta hai.
- **IMPLEMENTED** — Shop daily analytics — store views, calls, chats, sales save hote hain.
- **IMPLEMENTED** — Sales report files — owner PDF aur Excel download kar sakta hai.
- **IMPLEMENTED** — Push notifications — phone par alerts ja sakte hain.
- **IMPLEMENTED** — Push rules — `pushRules` default off. On hone par `sendUserPush` ek send gate se guzarta hai: essential alerts daily light limit mein nahi ginte, light alerts Nepal din mein 3 tak aur ek type ek baar, same item ya chat 6 ghante mein purani notification update hoti hai, quiet hours 21:00–07:00 Nepal time mein calls aur chat ke alawa alerts 07:00 tak rukte hain, aur 3 ignored light alerts ke baad woh type hafte mein ek baar. Shop summary lagbhag 19:00, individual seller summary lagbhag 09:00.
- **IMPLEMENTED** — Realtime updates — har signed-in app Socket.IO room `user:<id>` se `chat:update`, `chat:typing`, `call:update`, aur `notification:new` paati hai. Admin live activity bhi realtime hai.
- **IMPLEMENTED** — Moderation checks — restricted words, photo safety, duplicate checks.
- **IMPLEMENTED** — Tester data separation — tester listings public users ko nahi dikhti.
- **IMPLEMENTED** — Admin scopes — admin kaam permission ke hisaab se hota hai.
- **IMPLEMENTED** — Admin activity log — admin actions save hote hain.
- **IMPLEMENTED** — Field agent API — agents, targets, visits, steps, submit, day-7/day-14 checks, GPS flag, CSV export, daily route order, performance numbers, adhuri visit ka next-day reminder, training test, streak, monthly ranking, photo review, geo-fence alerts, aur rate list photo read.

---

## Languages

App English, Hindi, aur Nepali mein chal sakti hai.

- **IMPLEMENTED** — English app language.
- **IMPLEMENTED** — Hindi app language.
- **IMPLEMENTED** — Nepali app language.
- **IMPLEMENTED** — Language switch — user settings se language badal sakta hai.

---

## Journal

Codebase mein `journal` ya `diary` naam ka koi screen, route, ya model nahi mila.

**NOT IMPLEMENTED** — Journal — buyer ya seller ke liye alag journal/diary feature app mein nahi hai. Naya idea sochte waqt Journal ko absent maano.

Jo history aur activity tracking pehle se hai, wo Journal nahi hai. Ye already **IMPLEMENTED** hai, isliye inhe naya feature mat batao:

- **IMPLEMENTED** — Recently viewed screen — user ne jo items dekhe, unki history phone par save rehti hai. Home se aur Profile se khulti hai. Item khol sakte hain, list clear kar sakte hain.
- **IMPLEMENTED** — Recent searches — search box mein pehle ki searches dikhti hain.
- **IMPLEMENTED** — My Purchases screen — complete hui deals ki history dikhti hai.
- **IMPLEMENTED** — Payment history screen — plan bills aur receipts ki history dikhti hai.
- **IMPLEMENTED** — Wallet activity — deals se earned/spent aur transactions dikhte hain.
- **IMPLEMENTED** — Check-in history tab — pehle ke shop check-ins dikhte hain.
- **IMPLEMENTED** — Invite history — kaun join hua, ye Invite & earn screen par dikhta hai.
- **IMPLEMENTED** — Notifications list — pehle aaye alerts ki list dikhti hai.
- **IMPLEMENTED** — Admin activity page — website admin par kaun sa admin kya change kiya, time aur IP ke saath dikhta hai.
- **IMPLEMENTED** — Push send history — admin pehle bheje push dekh sakta hai.
- **IMPLEMENTED** — AI request log — admin AI requests ki history dekh sakta hai.

---

## Master Checklist

Is section se jaldi scan karo. Har line pehle se documented hai. Detail usi role section mein hai.

### Buyer scan

| Screen or area | Role | Key features |
|---|---|---|
| Home | Buyer | Nearby feed, location, search, photo search, collections, flash deals, map, naya app icon |
| Explore | Buyer | Products, paginated sellers, filters, categories, category loading, submitted-search demand event jab flag on ho |
| Search Results | Buyer | Text, voice, photo, recent searches, sort, geospatial nearby search, paginated sellers, anonymous demand notice, store come-over reply |
| Deal Area Map | Buyer | Map, radius, geospatial listing markers, save area, safe meetup spots |
| Item Detail | Buyer | Photos, chat, call, wishlist, share, report, compact seller/group buy actions |
| Wishlist, Recently Viewed, My Purchases | Buyer | Saved items aur completed deal history |
| Chat and Call | Buyer | Messages, offers, meetup, voice note, in-app call, websocket live updates |
| Profiles | Buyer | Seller, shop, follow, showroom, QR |
| Check-in, Leaderboard, Badges | Buyer | Store check-in, ranks, badges |
| Account | Buyer | Google sign-in, completed deals wala wallet, privacy, devices, QR se multiple accounts, offline switch par account safe, delete account, notification type switches, About section with Play Store review suggestions, star rating, aur duplicate review rok |

### Individual Seller scan

| Screen or area | Role | Key features |
|---|---|---|
| Seller Type Selection | Individual seller | Individual ya store mode |
| Individual Post Listing | Individual seller | Photos, video, AI fill, price, meetup, schedule |
| My Listings | Individual seller | Edit, sold, delete, boost, flash deal |
| Boost, Subscription, Payment History | Individual seller | Promote listing aur plan bills |

### Store Seller scan

| Screen or area | Role | Key features |
|---|---|---|
| Create / Edit Shop | Store seller | Shop details, verification, watermark |
| Shop Post Listing | Store seller | Price, stock, SKU, brand, variants, schedule |
| Shop Drafts and Bulk Import | Store seller | Offline drafts, full draft form, search words, AI refill, barcode, CSV/Excel, publish |
| Dashboard and Sales Report | Store seller | Today stats, month report, PDF, Excel, Live Demand board, mute, come-over reply |
| Storefront QR and Check-in QR | Store seller | Share, poster, WhatsApp status poster, visitor check-in |

### Field Agent scan

| Screen or area | Role | Key features |
|---|---|---|
| Agent Home, Targets, Visit, Training | Field agent | Duty, walk-in shop, GPS visit, checklist (self-test mein seller review aur rating), offline sync with GPS aur photos, retry, QR se dukandar account add, in-app chat aur call, streak, training test, flagged photo feedback, rate list photo drafts |
| My shops and Report | Field agent | Raw/complete tags, A-Z timeline, day and week counts |

### AI scan

| Feature | Role | Status |
|---|---|---|
| Listing fill, draft fill, barcode, price hint, agent rate list | Seller, field agent | **IMPLEMENTED** |
| Image search, voice search, voice sell | Buyer, seller | **IMPLEMENTED** |
| Photo safety, copied photo, price review | App | **IMPLEMENTED** |
| Admin AI accounts | Super Admin | **IMPLEMENTED** |

### Website scan

| Page | Role | Key features |
|---|---|---|
| Landing, Explore, Map, Listing | Website | Browse aur item padhna, paginated sellers, naya brand icon |
| Seller, Shop, Categories | Website | Public profiles aur categories |
| Features, How It Works, Sellers, Safety, FAQ | Website | Info pages |
| Download, Legal, Referral, Human Check, Security | Website | Install, policy, invite, checks |

### Super Admin scan

| Page | Role | Key features |
|---|---|---|
| Dashboard and Live Activity | Super Admin | Numbers, alerts, live users |
| Pending Review and Listings | Super Admin | Approve, reject, remove |
| Users, User Detail, Test Accounts | Super Admin | Suspend, strike, tester |
| Shops and Shop Verification | Super Admin | Verify, suspend, tax IDs |
| Reports, Scam, Reviews, Trust, Fraud | Super Admin | Safety actions |
| Support, Contact, Announcements | Super Admin | Reply, message, call, announce |
| Push Notifications | Super Admin | Custom push, history, interest alerts, push-rule counts |
| Plans, Check-in, Leaderboard | Super Admin | Payments, rewards, badges |
| Settings and Roles | Super Admin | Platform rules, live demand flag default off, pushRules flag default off, aur admin accounts |
| AI, Calls, Errors, Activity, Security | Super Admin | Setup, logs, two-step |
| Field Agents | Super Admin | Agents, market plan, visits, GPS, photos, CSV, daily route, performance, ranking, photo review, geo-fence, training, rate list flag |
| Mobile admin tabs and screens | Super Admin | In-app review, users, shops, payments, field agents |

### Backend scan

| Area | Status | What is saved or served |
|---|---|---|
| Account, listing, chat, shop | **IMPLEMENTED** | Login, posts, geospatial search, deal history, messages, analytics, demand events, matching, store alerts, live demand board |
| Reviews | **IMPLEMENTED** | Seller reviews, app review with star rating, duplicate review text rok |
| AI, media, map, categories | **IMPLEMENTED** | Suggest, upload, nearby, categories, paginated sellers |
| Push, realtime, moderation | **IMPLEMENTED** | Alerts, user websocket live updates, safety checks, pushRules send gate default off |
| Admin scopes and activity log | **IMPLEMENTED** | Permission ke hisaab se admin kaam |
| Field agents and shop onboarding | **IMPLEMENTED** | Visits, targets, GPS flag, day-7/14 activity, daily route, performance, next-day reminder, ranking, streak, photo review, geo-fence, training, rate list drafts |

### Languages scan

| Language | Status |
|---|---|
| English | **IMPLEMENTED** |
| Hindi | **IMPLEMENTED** |
| Nepali | **IMPLEMENTED** |
| Language switch in settings | **IMPLEMENTED** |

### Journal scan

| Item | Status |
|---|---|
| Journal / diary feature | **NOT IMPLEMENTED** |
| Recently viewed, recent searches, purchases, wallet, check-ins, invites, notifications | **IMPLEMENTED** |
| Push send log — type, user, item, sent, opened, muted | **IMPLEMENTED** |
| Admin activity, push history, AI request log | **IMPLEMENTED** |

Naya idea aaye to pehle ye file padho. Feature checklist, screen list, Super Admin pages, aur Journal section dekho. Agar feature **IMPLEMENTED** hai, use skip karo. Journal ko **NOT IMPLEMENTED** placeholder maano. Sirf wahi suggest karo jo is file mein nahi hai.
