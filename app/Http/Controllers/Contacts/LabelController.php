<?php

namespace App\Http\Controllers\Contacts;

use App\Http\Controllers\Controller;
use App\Models\ContactLabel;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/** Contact labels (groups): make, rename, delete (the contacts stay). */
class LabelController extends Controller
{
    public function store(Request $request): JsonResponse
    {
        $user = $request->user();
        $data = $request->validate(['name' => ['required', 'string', 'max:100', Rule::unique('contact_labels')->where('organization_id', $user->current_organization_id)->where('user_id', $user->id)]]);

        return response()->json(ContactLabel::create([...$data, 'organization_id' => $user->current_organization_id, 'user_id' => $user->id])->only('id', 'name'), 201);
    }

    public function update(Request $request, ContactLabel $label): JsonResponse
    {
        $user = $this->own($request, $label);
        $data = $request->validate(['name' => ['required', 'string', 'max:100', Rule::unique('contact_labels')->where('organization_id', $user->current_organization_id)->where('user_id', $user->id)->ignore($label->id)]]);
        $label->update($data);

        return response()->json($label->only('id', 'name'));
    }

    public function destroy(Request $request, ContactLabel $label): JsonResponse
    {
        $this->own($request, $label);
        $label->delete();

        return response()->json(['ok' => true]);
    }

    private function own(Request $request, ContactLabel $label)
    {
        $user = $request->user();
        abort_unless($label->user_id === $user->id && $label->organization_id === $user->current_organization_id, 404);

        return $user;
    }
}
