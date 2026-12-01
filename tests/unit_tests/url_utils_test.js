import "./test_helper.js";
import "../../lib/settings.js";
import "../../lib/url_utils.js";

context("isUrl", () => {
  should("accept valid URLs", async () => {
    assert.isTrue(await UrlUtils.isUrl("www.google.com"));
    assert.isTrue(await UrlUtils.isUrl("www.bbc.co.uk"));
    assert.isTrue(await UrlUtils.isUrl("yahoo.com"));
    assert.isTrue(await UrlUtils.isUrl("nunames.nu"));
    assert.isTrue(await UrlUtils.isUrl("user:pass@ftp.xyz.com/test"));

    assert.isTrue(await UrlUtils.isUrl("localhost/index.html"));
    assert.isTrue(await UrlUtils.isUrl("127.0.0.1:8192/test.php"));

    // IPv6
    assert.isTrue(await UrlUtils.isUrl("[::]:9000"));

    // Long TLDs
    assert.isTrue(await UrlUtils.isUrl("testing.social"));
    assert.isTrue(await UrlUtils.isUrl("testing.onion"));

    // // Internal URLs.
    assert.isTrue(
      await UrlUtils.isUrl(
        "moz-extension://c66906b4-3785-4a60-97bc-094a6366017e/pages/options.html",
      ),
    );
  });

  should("reject invalid URLs", async () => {
    assert.isFalse(await UrlUtils.isUrl("a.x"));
    assert.isFalse(await UrlUtils.isUrl("www-domain-tld"));
    assert.isFalse(await UrlUtils.isUrl("http://www.example.com/ has-space"));
  });
});

context("convertToUrl", () => {
  should("recognize and encode absolute file paths", async () => {
    const path = "/tmp/design drafts/cycle #1?100%.svg";
    assert.isTrue(await UrlUtils.isUrl(path));
    assert.equal(
      "file:///tmp/design%20drafts/cycle%20%231%3F100%25.svg",
      await UrlUtils.convertToUrl(path),
    );
    assert.equal(null, await UrlUtils.convertToUrl("//example.com/path"));
  });

  should("detect and clean up valid URLs", async () => {
    assert.equal("http://www.google.com/", await UrlUtils.convertToUrl("http://www.google.com/"));
    assert.equal(
      "http://www.google.com/",
      await UrlUtils.convertToUrl("    http://www.google.com/     "),
    );
    assert.equal("http://www.google.com", await UrlUtils.convertToUrl("www.google.com"));
    assert.equal("http://google.com", await UrlUtils.convertToUrl("google.com"));
    assert.equal("http://localhost", await UrlUtils.convertToUrl("localhost"));
    assert.equal("http://xyz.museum", await UrlUtils.convertToUrl("xyz.museum"));
    assert.equal("chrome://extensions", await UrlUtils.convertToUrl("chrome://extensions"));
    assert.equal(
      "chrome://settings/manageProfile",
      await UrlUtils.convertToUrl("helium://settings/manageProfile"),
    );
    assert.equal(
      "http://user:pass@ftp.xyz.com/test",
      await UrlUtils.convertToUrl("user:pass@ftp.xyz.com/test"),
    );
    assert.equal("http://127.0.0.1", await UrlUtils.convertToUrl("127.0.0.1"));
    assert.equal("http://127.0.0.1:8080", await UrlUtils.convertToUrl("127.0.0.1:8080"));
    assert.equal("http://[::]:8080", await UrlUtils.convertToUrl("[::]:8080"));
    assert.equal("view-source:    0.0.0.0", await UrlUtils.convertToUrl("view-source:    0.0.0.0"));
    assert.equal(
      "javascript:alert('25 % 20 * 25%20');",
      await UrlUtils.convertToUrl("javascript:alert('25 % 20 * 25%20');"),
    );
  });
});

context("createSearchUrl", () => {
  should("replace %S without encoding", () => {
    assert.equal(
      "https://www.github.com/MR-5OBOT/brovim/pulls",
      UrlUtils.createSearchUrl("brovim/pulls", "https://www.github.com/MR-5OBOT/%S"),
    );
  });
});

context("hasChromeProtocol", () => {
  should("detect chrome prefixes of URLs", () => {
    assert.isTrue(UrlUtils.hasChromeProtocol("about:foobar"));
    assert.isTrue(UrlUtils.hasChromeProtocol("view-source:foobar"));
    assert.isTrue(UrlUtils.hasChromeProtocol("chrome-extension:foobar"));
    assert.isTrue(UrlUtils.hasChromeProtocol("data:foobar"));
    assert.isTrue(UrlUtils.hasChromeProtocol("data:"));
    assert.isFalse(UrlUtils.hasChromeProtocol(""));
    assert.isFalse(UrlUtils.hasChromeProtocol("about"));
    assert.isFalse(UrlUtils.hasChromeProtocol("view-source"));
    assert.isFalse(UrlUtils.hasChromeProtocol("chrome-extension"));
    assert.isFalse(UrlUtils.hasChromeProtocol("data"));
    assert.isFalse(UrlUtils.hasChromeProtocol("data :foobar"));
  });
});

context("hasJavascriptProtocol", () => {
  should("detect javascript: URLs", () => {
    assert.isTrue(UrlUtils.hasJavascriptProtocol("javascript:foobar"));
    assert.isFalse(UrlUtils.hasJavascriptProtocol("http:foobar"));
  });
});
