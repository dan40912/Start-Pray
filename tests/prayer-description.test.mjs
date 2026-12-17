import test from "node:test";
import assert from "node:assert/strict";
import { formatPrayerDescription } from "../src/lib/htmlSanitizer.js";

test("plain prayer descriptions preserve line breaks and blank-line paragraphs", () => {
  const description = "近況\r\n請為家人代禱\r\n \r\n1. 平安\n2. 健康";
  assert.equal(
    formatPrayerDescription(description),
    "<p>近況<br>請為家人代禱</p><p>1. 平安<br>2. 健康</p>"
  );
});

test("legacy prayer descriptions preserve rich text after sanitizing", () => {
  const description = "<p>近況<br>新的一行</p>\n<ol><li>平安</li><li>健康</li></ol><script>bad()</script>";
  assert.equal(
    formatPrayerDescription(description),
    "<p>近況<br />新的一行</p>\n<ol><li>平安</li><li>健康</li></ol>"
  );
});

test("plain prayer descriptions keep escaped markup and handle empty input", () => {
  assert.equal(formatPrayerDescription("3 < 5\n平安 & 健康"), "<p>3 &lt; 5<br>平安 &amp; 健康</p>");
  assert.equal(formatPrayerDescription(" \n\n "), null);
});
