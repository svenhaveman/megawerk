<?php

namespace App\Http\Controllers\Notifications;

use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Notifications\DatabaseNotification;

/** The bell in the top bar: your latest notifications, and marking them read. */
class NotificationController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $user = $request->user();

        return response()->json([
            'notifications' => $user->notifications()->limit(30)->get()->map(fn (DatabaseNotification $notification) => [
                'id' => $notification->id,
                ...$notification->data,
                'read' => $notification->read_at !== null,
                'created_at' => $notification->created_at,
            ]),
            'unread' => $user->unreadNotifications()->count(),
        ]);
    }

    /** Mark some (or, with no ids, all) as read. */
    public function read(Request $request): JsonResponse
    {
        $data = $request->validate(['ids' => ['sometimes', 'array', 'max:100'], 'ids.*' => ['string']]);
        $request->user()->unreadNotifications()
            ->when(isset($data['ids']), fn ($query) => $query->whereIn('id', $data['ids']))
            ->update(['read_at' => now()]);

        return response()->json(['unread' => $request->user()->unreadNotifications()->count()]);
    }
}
