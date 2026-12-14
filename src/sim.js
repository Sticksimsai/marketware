// DRY_RUN chain: same interface as chain.js, no network. Prices random-walk and the
// treasury wallet is topped up now and then, as the outside bot would.
const { Keypair } = require('@solana/web3.js');
const SOL = 'So11111111111111111111111111111111111111112';
const state = new Map();
const rnd = () => Math.random().toString(36).slice(2, 10);
const sig = () => 'sim' + rnd() + rnd();

function s(mint) {
  if (!state.has(mint)) state.set(mint, { price: 0.00000004 + Math.random() * 0.0000003 });
  const st = state.get(mint);
  st.price *= 1 + (Math.random() - 0.5) * 0.03 + (Math.random() < 0.03 ? (Math.random() - 0.5) * 0.14 : 0); // drift + rare jumps
  return st;
}

const PAIRS = [
  { mint: SOL, symbol: 'SOL', name: 'Solana', icon: null, decimals: 9, category: 'crypto' },
  { mint: '6GmAFSYs4gk3FDao5FzzySQpPZaWsa4rUJHacpMpUNgx', symbol: 'STONK', name: 'StonkFun', icon: null, decimals: 6, category: 'crypto' },
  { mint: 'XsNVDAsim11111111111111111111111111111111111', symbol: 'NVDAx', name: 'NVIDIA xStock', icon: null, decimals: 8, category: 'stock' },
  { mint: 'XsTSLAsim11111111111111111111111111111111111', symbol: 'TSLAx', name: 'Tesla xStock', icon: null, decimals: 8, category: 'stock' },
  { mint: 'XsSPYsim111111111111111111111111111111111111', symbol: 'SPYx', name: 'S&P 500 xStock', icon: null, decimals: 8, category: 'stock' },
  { mint: 'XsAAPLsim11111111111111111111111111111111111', symbol: 'AAPLx', name: 'Apple xStock', icon: null, decimals: 8, category: 'stock' },
];
const balances = new Map();
const add = (pk, l) => balances.set(pk, Math.floor((balances.get(pk) ?? 600_000_000) + Number(l)));

module.exports = {
  SOL,
  // Demo stand-in for looking a coin up on StonkFun: any address-shaped text is "found".
  async findStonkCoin(mint) {
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) throw new Error('That is not a valid contract address');
    if (/^1111/.test(mint)) throw new Error('Could not find this coin on StonkFun. Only coins launched on StonkFun can be plugged in.');
    const q = PAIRS[mint.charCodeAt(0) % PAIRS.length], words = ['Ticker', 'Candle', 'Bull', 'Desk', 'Tape', 'Float'];
    const w = words[mint.charCodeAt(1) % words.length];
    return { mint, pool: Keypair.generate().publicKey.toBase58(), creator: Keypair.generate().publicKey.toBase58(), graduated: mint.charCodeAt(2) % 4 === 0, status: 0, raisedSol: 2 + (mint.charCodeAt(3) % 40), taxBps: mint.charCodeAt(4) % 3 === 0 ? 100 : 0,
      quote: { mint: q.mint, symbol: q.symbol, icon: q.icon, decimals: q.decimals, program: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' }, name: w + ' Coin', symbol: w.toUpperCase(), uri: null, image: null };
  },
  async solBalance(pk) {
    if (pk.startsWith('DemoWa11et')) return 5_000_000_000;
    if (Math.random() < 0.08) add(pk, 20_000_000 + Math.random() * 120_000_000); // the bot tops the treasury up
    return balances.get(pk) ?? 600_000_000;
  },
  async mintProgram() { return 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'; },
  async mintDecimals(mint) { return (PAIRS.find((p) => p.mint === mint) || {}).decimals ?? 6; },
  async tokenBalance() { return 0n; },
  async lamportsPerUnit(mint) { return mint === SOL ? 1 : mint.startsWith('Xs') ? 0.012 : 30; },
  async buildUserSwap() { return { tx: Buffer.from('sim-swap').toString('base64'), minOut: 14_000_000n }; },
  async launchPairs() { return PAIRS; },
  async coinPrice(p) { return { price: s(p.mint).price, graduated: false }; },
  async buy(kp, p, lamports) {
    const st = s(p.mint), price = st.price;
    st.price *= 1 + Math.min(0.03, (Number(lamports) / 1e9) * 0.4); // our trades move the curve
    add(kp.publicKey.toBase58(), -Number(lamports));
    return { sig: sig(), inAmount: BigInt(lamports), outAmount: BigInt(Math.floor((Number(lamports) / 1e9 / price) * 1e6)) };
  },
  async sell(kp, p, tokens) {
    const st = s(p.mint), out = BigInt(Math.floor((Number(tokens) / 1e6) * st.price * 1e9));
    st.price *= 1 - Math.min(0.03, (Number(out) / 1e9) * 0.4);
    add(kp.publicKey.toBase58(), Number(out));
    return { sig: sig(), inAmount: BigInt(tokens), outAmount: out };
  },
  async buildLaunch({ mintSecret }) {
    const mint = Keypair.fromSecretKey(mintSecret).publicKey.toBase58();
    return { mint, pool: Keypair.generate().publicKey.toBase58(), txs: [Buffer.from('sim-create').toString('base64')] };
  },
  async submitSigned(txs) { return txs.map(() => sig()); },
  async marketTrades(mint, until, quoteMint) { // demo: an occasional random trader
    if (Math.random() > 0.35) return { last: until, trades: [] };
    const side = Math.random() > 0.45 ? 'buy' : 'sell', sol = 0.02 + Math.random() * 0.6, sg = sig();
    return { last: sg, trades: [{ sig: sg, at: Math.floor(Date.now() / 1000), side, trader: Keypair.generate().publicKey.toBase58(), tokens: BigInt(Math.floor((sol / s(mint).price) * 1e6)), quote: BigInt(Math.floor((sol * 1e9) / (await module.exports.lamportsPerUnit(quoteMint)))) }] };
  },
};
