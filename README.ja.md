# Sign-in Keeper for Claude Code

[English](https://github.com/moriyama-dev/vscode-claude-code-sign-in-keeper/blob/main/README.md) | 日本語

不具合や要望は [GitHub の Issues](https://github.com/moriyama-dev/vscode-claude-code-sign-in-keeper/issues) へどうぞ。

Claude Code の普通のログインは、約1か月で切れます。使っていても延びません。SSH でつなぐサーバーごとに、毎月ログインし直すことになります。この拡張は、つないだマシンごとにログインがいつ切れるかを表示し、ボタン1つで更新します。更新は、普通のログインか、1年使えるトークンかを選べます。

## できること

- **2つの認証情報を両方表示します。** アクティビティバーの画面に、マシンごとの「1年トークン」と「普通のログイン」、それぞれの期限と残り日数、Claude Code がどちらを使っているかを並べます。両方あるときは1年トークンのほうが優先され、画面にもそう表示します。
- **前につないだマシンも並べます。** 最後に確かめた時点の情報で一覧に残るので、開く前にどのサーバーの更新が必要か分かります。
- **ステータスバーに残り日数。** いまの窓がつないでいるマシンの分を、`Claude 1年 · 残り352日` や `Claude · 残り28日` のように出します。残りが少なくなると黄色（初期値は7日）、最後の3日は赤になります。表示はオフにもできます。
- **一続きで更新します。**「ログインを更新…」から選びます。
  - **1年トークンを発行する**: ターミナルで `claude setup-token` を動かし、新しいトークンが使えるかを確かめてから、そのマシンの Claude Code の設定に保存し、古いトークンを外します。
  - **普通にログインし直す**: ターミナルで `claude auth login` を動かし、期限が延びたことを確かめます。
  - **1年トークンを使うのをやめる**: 普通のログインに戻します。
- **切れる前に知らせます。** 1日1回、「更新する」ボタンつきで通知します。

## 更新のしくみ

この拡張は、Claude Code の公式のコマンドを VS Code のターミナルで動かします。Remote-SSH の窓では、承認のページが手元の PC のブラウザーで開き、その結果は VS Code がサーバーへ返すので、何もコピーせずに済みます。そのブラウザーで claude.ai にログイン済みなら、承認はたいていクリック1回か、それも要りません。

1年トークンは、Claude Code が読む場所に保存します。そのマシンの `~/.claude/settings.json`（`$CLAUDE_CONFIG_DIR` を指定していればそちら）の `env.CLAUDE_CODE_OAUTH_TOKEN` です。`claude` コマンドと Claude Code 拡張の両方がこれを使います。新しく始める Claude Code のセッションから使われるので、開いているセッションは開き直してください。

1年トークンに切り替えても、普通のログインの記録はそのまま残します。予備として残り、いつでも戻せます。

## 知っておいてほしいこと

- **1年トークンで使えるのは、会話とコーディングだけです。** Remote Control、Claude in Chrome、claude.ai で追加したコネクターには普通のログインが要ります。Claude Code の長期トークンには、モデルを使う権限しか付かないためです。これらを使うマシンでは、普通のログインのままにしてください。
- **古いトークンは、claude.ai でログアウトするまで有効なままです。** 取り消すコマンドや API は無いので、拡張はマシンの設定から外したうえで、どれをログアウトすればよいかを案内します。claude.ai の 設定 → アカウント →「ログインしている場所」を開き、拡張が示すサインイン日時の「Claude Code トークン」の行で「…」→「ログアウト」を選んでください。2ページ目以降にあることもあります。「Claude Code」だけの行は普通のログインなので、触らないでください。日時が合うように、設定の「タイムゾーン」を自分のものにしておくと確実です。
- **API の設定があると、そちらが使われます。** `ANTHROPIC_API_KEY`、`ANTHROPIC_AUTH_TOKEN`、`apiKeyHelper`、クラウドの設定があると、Claude Code はどちらの認証情報も使いません。そのときは画面に表示します。
- 1年トークンの発行には、`claude setup-token` が使える Claude のプラン（Pro、Max、Team、Enterprise）が要ります。

## プライバシー

- トークンは、そのマシンの外に出しません。ログにも画面にも出さず、拡張が保存することもありません。あとで見分けるために、短い指紋（SHA-256 のハッシュの一部）と発行日・期限だけを、そのマシンの拡張専用のフォルダーに残します。
- マシンの一覧は VS Code が手元の PC に保存します。中身は名前と日時と状態名だけです。
- 拡張そのものは、どこにも何も送りません。新しいトークンを保存する前に、そのトークンで Claude Code に短い質問を1つ投げて確かめます。プランの使用量はごくわずかです。

## 必要なもの

- そのマシンの Claude Code（Claude Code 拡張か、`claude` コマンド）
- マシンの OS は Linux、macOS、Windows。Windows では拡張がターミナルの中身を読めないので、表示された新しいトークンをコピーして、出てくる入力欄に貼り付けてもらいます。

## インストール

この拡張は、Claude Code が動いているマシンの上で動きます。Remote-SSH の窓では、**リモート側に**入れてください（拡張機能ビューに「SSH: … にインストール」のボタンが出ます）。VS Code も VSCodium も、入れたあとは自動で更新します。

### VS Code（Windows、macOS、Linux）

1. 拡張機能ビューを開きます（`Ctrl+Shift+X`、macOS は `Cmd+Shift+X`）。
2. **Sign-in Keeper for Claude Code** を検索して「インストール」を押します。

ターミナルからでも入れられます。

```bash
code --install-extension moriyama-dev.vscode-claude-code-sign-in-keeper
```

### VSCodium（Windows、macOS、Linux）

[Open VSX](https://open-vsx.org/extension/moriyama-dev/vscode-claude-code-sign-in-keeper) で公開しています。拡張機能ビューで検索するか、次を実行します。

```bash
codium --install-extension moriyama-dev.vscode-claude-code-sign-in-keeper
```

### ファイルから

[GitHub](https://github.com/moriyama-dev/vscode-claude-code-sign-in-keeper/releases) の各リリースに `.vsix` ファイルがあります。拡張機能ビューの「…」→「VSIX からのインストール…」で入れます。この方法では自動で更新されません。

## 設定

| 設定                                       | 初期値 | 内容                                                                                                                       |
| ------------------------------------------ | ------ | -------------------------------------------------------------------------------------------------------------------------- |
| `claudeCodeSignInKeeper.statusBar.enabled` | `true` | ステータスバーに残り日数を出します。                                                                                       |
| `claudeCodeSignInKeeper.warningDays`       | `7`    | 残り日数がこれより少なくなったら知らせます。                                                                               |
| `claudeCodeSignInKeeper.timeZone`          | （空） | 日時のタイムゾーン（例: `America/Toronto`）。空のときはマシンのタイムゾーンを使います。サーバーでは UTC のことが多いです。 |

## フィードバック

「問題を報告」と「要望を伝える」は、画面の「…」メニューとコマンドパレットにあります。拡張の版、エディター、OS を書き込んだ状態で、GitHub の新しい Issue の画面が開きます。トークン、マシンの名前、アカウントの情報は入れません。

## ライセンス

[MIT](LICENSE)
