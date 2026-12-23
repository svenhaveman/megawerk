<?php

namespace App\Mail;

use App\Models\CalendarEvent;
use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;

/** An email reminder of an event. */
class CalendarReminderMail extends Mailable
{
    use Queueable;

    public function __construct(public CalendarEvent $event, public string $when) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: 'Reminder: '.($this->event->title ?: '(No title)').' @ '.$this->when);
    }

    public function content(): Content
    {
        return new Content(markdown: 'mail.calendar-reminder');
    }
}
