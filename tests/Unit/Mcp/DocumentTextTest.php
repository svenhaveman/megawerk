<?php

namespace Tests\Unit\Mcp;

use App\Support\Mcp\DocumentText;
use Tests\TestCase;

/** A document as the Markdown an AI assistant reads: structure kept, text never turned into markup by accident. */
class DocumentTextTest extends TestCase
{
    private static function text(string $text, array $marks = []): array
    {
        return array_filter(['type' => 'text', 'text' => $text, 'marks' => $marks ?: null]);
    }

    private static function paragraph(array ...$content): array
    {
        return ['type' => 'paragraph', 'content' => $content];
    }

    public function test_a_document_keeps_its_structure_as_markdown(): void
    {
        $doc = ['type' => 'doc', 'content' => [
            ['type' => 'heading', 'attrs' => ['level' => 2], 'content' => [self::text('Plan')]],
            self::paragraph(self::text('Read '), self::text('this ', [['type' => 'bold']]), self::text('site', [['type' => 'link', 'attrs' => ['href' => 'https://example.com']]]), ['type' => 'footnote', 'attrs' => ['text' => 'A note']]),
            ['type' => 'bulletList', 'content' => [
                ['type' => 'listItem', 'content' => [self::paragraph(self::text('One')), ['type' => 'orderedList', 'content' => [['type' => 'listItem', 'content' => [self::paragraph(self::text('Inner'))]]]]]],
            ]],
            ['type' => 'taskList', 'content' => [['type' => 'taskItem', 'attrs' => ['checked' => true], 'content' => [self::paragraph(self::text('Done'))]]]],
            ['type' => 'table', 'content' => [
                ['type' => 'tableRow', 'content' => [['type' => 'tableHeader', 'content' => [self::paragraph(self::text('A|B'))]], ['type' => 'tableHeader', 'content' => [self::paragraph(self::text('C'))]]]],
                ['type' => 'tableRow', 'content' => [['type' => 'tableCell', 'content' => [self::paragraph(self::text('1'))]], ['type' => 'tableCell', 'content' => [self::paragraph(self::text('2'))]]]],
            ]],
            ['type' => 'codeBlock', 'attrs' => ['language' => 'php'], 'content' => [self::text('echo 1;')]],
            ['type' => 'image', 'attrs' => ['src' => 'data:image/png;base64,AAAA', 'alt' => 'Logo']],
        ]];

        $this->assertSame(<<<'MD'
            ## Plan

            Read **this** [site](https://example.com)[^1]

            - One
              1. Inner

            - [x] Done

            | A\|B | C |
            | --- | --- |
            | 1 | 2 |

            ```php
            echo 1;
            ```

            [Image: Logo]

            [^1]: A note

            MD, DocumentText::document($doc));
    }

    public function test_markdown_characters_in_text_stay_text(): void
    {
        $doc = ['type' => 'doc', 'content' => [self::paragraph(self::text('Use *stars* and [brackets]'), self::text(' `code`', [['type' => 'code']]))]];

        $this->assertSame("Use \\*stars\\* and \\[brackets\\]``  `code` ``\n", DocumentText::document($doc));
    }
}
