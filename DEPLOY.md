# How to put Market verdict online (about 5 minutes)

You need a computer with Node.js installed (nodejs.org, LTS version).

1. Unzip `market-verdict.zip` into a folder.
2. Open a terminal in that folder.
3. Run: `npx vercel login` and sign in with the same account as your Vercel team.
4. Run: `npx vercel --prod`
   - "Set up and deploy?" → Yes
   - Scope → neureka-healths-projects
   - "Link to existing project?" → No
   - Project name → market-verdict
   - Directory → ./ (press Enter)
   - Override settings? → No
5. It prints a link like https://market-verdict-xxxx.vercel.app. Open it on your phone and bookmark it.

Check that live data works: open <your link>/api/selftest. You should see a verdict for each coin.

Optional: Claude's "second opinion" button. In Vercel → market-verdict → Settings → Environment Variables,
add ANTHROPIC_API_KEY (from console.anthropic.com), then run `npx vercel --prod` again.

To try it without deploying: run `npx vercel dev` in the folder and open http://localhost:3000
