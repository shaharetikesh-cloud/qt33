package com.unified.msedcl.workspace;

import android.app.Activity;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.play.core.appupdate.AppUpdateManager;
import com.google.android.play.core.appupdate.AppUpdateManagerFactory;
import com.google.android.play.core.appupdate.AppUpdateOptions;
import com.google.android.play.core.install.model.AppUpdateType;
import com.google.android.play.core.install.model.UpdateAvailability;

@CapacitorPlugin(name = "PlayInAppUpdate")
public class PlayInAppUpdatePlugin extends Plugin {
    private static final int UPDATE_REQUEST_CODE = 91033;
    private AppUpdateManager appUpdateManager;

    @Override
    public void load() {
        appUpdateManager = AppUpdateManagerFactory.create(getContext());
    }

    private int resolveUpdateType(String mode) {
        return "immediate".equalsIgnoreCase(mode)
            ? AppUpdateType.IMMEDIATE
            : AppUpdateType.FLEXIBLE;
    }

    private JSObject unavailableResult(String reason) {
        JSObject result = new JSObject();
        result.put("available", false);
        if (reason != null && !reason.isEmpty()) {
            result.put("reason", reason);
        }
        return result;
    }

    @PluginMethod
    public void checkForUpdate(PluginCall call) {
        int updateType = resolveUpdateType(call.getString("mode", "flexible"));

        appUpdateManager
            .getAppUpdateInfo()
            .addOnSuccessListener(info -> {
                if (info.updateAvailability() != UpdateAvailability.UPDATE_AVAILABLE) {
                    call.resolve(unavailableResult("no_update"));
                    return;
                }
                if (!info.isUpdateTypeAllowed(updateType)) {
                    call.resolve(unavailableResult("type_not_allowed"));
                    return;
                }

                JSObject result = new JSObject();
                result.put("available", true);
                result.put("updateType", updateType == AppUpdateType.IMMEDIATE ? "immediate" : "flexible");
                call.resolve(result);
            })
            .addOnFailureListener(error -> call.resolve(unavailableResult(
                error.getMessage() != null ? error.getMessage() : "check_failed"
            )));
    }

    @PluginMethod
    public void startUpdate(PluginCall call) {
        int updateType = resolveUpdateType(call.getString("mode", "flexible"));
        Activity activity = getActivity();

        if (activity == null) {
            call.resolve(unavailableResult("no_activity"));
            return;
        }

        appUpdateManager
            .getAppUpdateInfo()
            .addOnSuccessListener(info -> {
                if (info.updateAvailability() != UpdateAvailability.UPDATE_AVAILABLE
                    || !info.isUpdateTypeAllowed(updateType)) {
                    call.resolve(unavailableResult("not_available"));
                    return;
                }

                try {
                    appUpdateManager.startUpdateFlowForResult(
                        info,
                        activity,
                        AppUpdateOptions.newBuilder(updateType).build(),
                        UPDATE_REQUEST_CODE
                    );
                    JSObject result = new JSObject();
                    result.put("started", true);
                    call.resolve(result);
                } catch (Exception error) {
                    call.resolve(unavailableResult(
                        error.getMessage() != null ? error.getMessage() : "start_failed"
                    ));
                }
            })
            .addOnFailureListener(error -> call.resolve(unavailableResult(
                error.getMessage() != null ? error.getMessage() : "start_failed"
            )));
    }
}
