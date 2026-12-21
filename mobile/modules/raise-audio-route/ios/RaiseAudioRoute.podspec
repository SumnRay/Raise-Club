Pod::Spec.new do |s|
  s.name           = 'RaiseAudioRoute'
  s.version        = '0.1.0'
  s.summary        = 'Raise Club speaker route selection'
  s.description    = 'Selects the system communication output while a voice call is active.'
  s.author         = 'Raise Club'
  s.homepage       = 'https://expo.dev'
  s.source         = { :git => '' }
  s.license        = { :type => 'MIT' }
  s.platform       = :ios, '15.1'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files   = '**/*.{h,m,mm,swift,hpp,cpp}'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
